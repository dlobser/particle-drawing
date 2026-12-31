/**
 * Outliner tree (spec "outliner"): By Layer (layers > drawings > groups > strokes) or By Surface
 * (surfaces > child nodes > groups > strokes). Strokes join a group through `stroke.group`
 * (a group node id); groups nest through `node.parent`. Pure: builds rows from a document.
 */
import { drawingAt, findComp, layerClips, type Drawing, type Id, type Layer, type PDDocument, type SceneNode, type Stroke } from '../../core';

export type ItemKind = 'folder' | 'layer' | 'drawing' | 'group' | 'stroke' | 'node' | 'look' | 'clip';

export interface TreeItem {
  key: string;
  kind: ItemKind;
  /** Document object id (layers, nodes, strokes, looks). */
  id?: Id;
  label: string;
  children: TreeItem[];
  /** For drawings: owning layer. */
  layerId?: Id;
  drawingId?: Id;
}

export interface TreeOptions {
  mode: 'layer' | 'surface';
  /** Show every drawing, not only the one at the current frame. */
  allDrawings: boolean;
  frame: number;
}

export function strokeLabel(s: Stroke, index: number): string {
  return (s.name as string | undefined) || `Stroke ${String(index + 1).padStart(4, '0')}`;
}

function nodeItem(n: SceneNode, kind: ItemKind = n.type === 'group' ? 'group' : 'node'): TreeItem {
  return { key: `n:${n.id}`, kind, id: n.id, label: n.name || n.type, children: [] };
}

/** Group chain of a stroke, outermost first (cycles guarded). */
function groupChain(doc: PDDocument, s: Stroke): SceneNode[] {
  const chain: SceneNode[] = [];
  const seen = new Set<Id>();
  let g = s.group as Id | undefined;
  while (g && !seen.has(g)) {
    seen.add(g);
    const n = doc.nodes.find((x) => x.id === g);
    if (!n || n.type !== 'group') break;
    chain.unshift(n);
    g = n.parent ?? undefined;
  }
  return chain;
}

/** Place strokes under their groups (groups created on demand under `root`). */
function strokesInto(doc: PDDocument, root: TreeItem, strokes: Stroke[], indexOf: Map<Id, number>, prefix: string) {
  const groupItems = new Map<Id, TreeItem>();
  for (const s of strokes) {
    let parent = root;
    for (const g of groupChain(doc, s)) {
      let gi = groupItems.get(g.id);
      if (!gi) {
        gi = { ...nodeItem(g, 'group'), key: `${prefix}:g:${g.id}` };
        groupItems.set(g.id, gi);
        parent.children.push(gi);
      }
      parent = gi;
    }
    parent.children.push({ key: `${prefix}:s:${s.id}`, kind: 'stroke', id: s.id, label: strokeLabel(s, indexOf.get(s.id) ?? 0), children: [] });
  }
}

function nodeSubtree(doc: PDDocument, n: SceneNode, depthGuard = new Set<Id>()): TreeItem {
  const it = nodeItem(n);
  if (depthGuard.has(n.id)) return it;
  depthGuard.add(n.id);
  for (const c of doc.nodes) if (c.parent === n.id) it.children.push(nodeSubtree(doc, c, depthGuard));
  return it;
}

export function buildTree(doc: PDDocument, o: TreeOptions): TreeItem[] {
  const indexOf = new Map(doc.strokes.map((s, i) => [s.id, i]));
  const byId = new Map(doc.strokes.map((s) => [s.id, s]));
  const folder = (key: string, label: string, children: TreeItem[]): TreeItem => ({ key, kind: 'folder', label, children });
  const ofType = (t: string) => doc.nodes.filter((n) => n.type === t);
  const out: TreeItem[] = [];

  if (o.mode === 'layer') {
    out.push(folder('f:cameras', 'Cameras', ofType('camera').map((n) => nodeItem(n))));
    out.push(folder('f:surfaces', 'Surfaces', ofType('surface').map((n) => nodeItem(n))));
    const layers = doc.layers.map((l: Layer) => {
      const li: TreeItem = { key: `l:${l.id}`, kind: 'layer', id: l.id, label: l.name, children: [] };
      // a comp layer lists its clips (core/comps)
      for (const c of layerClips(l))
        li.children.push({ key: `c:${c.id}`, kind: 'clip', id: c.id, label: `${c.name || findComp(doc, c.comp)?.name || 'comp'} @ ${c.start} (${c.length} f)`, children: [], layerId: l.id });
      const drawings: Drawing[] = o.allDrawings ? l.drawings : ([drawingAt(l, o.frame)].filter(Boolean) as Drawing[]);
      for (const d of drawings) {
        const di: TreeItem = {
          key: `d:${d.id}`, kind: 'drawing', label: `Drawing @ ${d.start}${d.length > 1 ? ` (hold ${d.length})` : ''}`, children: [],
          layerId: l.id, drawingId: d.id,
        };
        strokesInto(doc, di, d.strokes.map((id) => byId.get(id)).filter((s): s is Stroke => !!s), indexOf, `d:${d.id}`);
        li.children.push(di);
      }
      return li;
    });
    out.push(folder('f:layers', 'Layers', layers));
    const rootGroups = ofType('group').filter((g) => !g.parent || !doc.nodes.some((n) => n.id === g.parent));
    out.push(folder('f:groups', 'Groups', rootGroups.map((g) => nodeSubtree(doc, g))));
    out.push(folder('f:forces', 'Forces', ofType('force').map((n) => nodeItem(n))));
    out.push(folder('f:frames', 'Symmetry frames', ofType('symmetryFrame').map((n) => nodeItem(n))));
  } else {
    const visibleStrokes = new Set<Id>();
    for (const l of doc.layers) {
      const ds = o.allDrawings ? l.drawings : ([drawingAt(l, o.frame)].filter(Boolean) as Drawing[]);
      for (const d of ds) d.strokes.forEach((id) => visibleStrokes.add(id));
    }
    const roots = doc.nodes.filter((n) => !n.parent || !doc.nodes.some((x) => x.id === n.parent));
    for (const n of roots) {
      const it = nodeSubtree(doc, n);
      if (n.type === 'surface') {
        const strokes = doc.strokes.filter((s) => s.surface === n.id && visibleStrokes.has(s.id));
        strokesInto(doc, it, strokes, indexOf, `s:${n.id}`);
      }
      out.push(it);
    }
  }
  out.push(folder('f:looks', 'Looks', doc.looks.map((l) => ({ key: `lk:${l.id}`, kind: 'look', id: l.id, label: l.name, children: [] }))));
  return out;
}

/** Depth-first rows with filtering by name (parents of matches are kept). */
export function flatten(items: TreeItem[], collapsed: ReadonlySet<string>, filter = ''): { item: TreeItem; depth: number }[] {
  const f = filter.trim().toLowerCase();
  const rows: { item: TreeItem; depth: number }[] = [];
  const matches = (it: TreeItem): boolean => !f || it.label.toLowerCase().includes(f) || it.children.some(matches);
  const walk = (list: TreeItem[], depth: number) => {
    for (const it of list) {
      if (!matches(it)) continue;
      rows.push({ item: it, depth });
      if (!collapsed.has(it.key) || f) walk(it.children, depth + 1);
    }
  };
  walk(items, 0);
  return rows;
}

/** Strokes similar to `ref` by look, colour, surface or frame (drawing at the same frame). */
export function similarStrokes(doc: PDDocument, ref: Stroke, by: 'look' | 'color' | 'surface' | 'frame', frame: number): Id[] {
  if (by === 'frame') {
    const out: Id[] = [];
    for (const l of doc.layers) {
      const d = drawingAt(l, frame);
      if (d) out.push(...d.strokes);
    }
    return out;
  }
  const close = (a: number[], b: number[]) => a.every((v, i) => Math.abs(v - (b[i] ?? 0)) < 0.02);
  return doc.strokes
    .filter((s) => (by === 'look' ? s.look === ref.look : by === 'surface' ? s.surface === ref.surface : close(s.color, ref.color)))
    .map((s) => s.id);
}

/** All strokes inside a group (nested groups included). */
export function strokesInGroup(doc: PDDocument, groupId: Id): Id[] {
  const inside = new Set<Id>([groupId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const n of doc.nodes) if (n.type === 'group' && n.parent && inside.has(n.parent) && !inside.has(n.id)) {
      inside.add(n.id);
      grew = true;
    }
  }
  return doc.strokes.filter((s) => s.group && inside.has(s.group as Id)).map((s) => s.id);
}

/** Would making `child` a child of `parent` create a cycle? */
export function wouldCycle(doc: PDDocument, child: Id, parent: Id | null): boolean {
  let p = parent;
  const seen = new Set<Id>();
  while (p && !seen.has(p)) {
    if (p === child) return true;
    seen.add(p);
    p = doc.nodes.find((n) => n.id === p)?.parent ?? null;
  }
  return false;
}
