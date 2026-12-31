/**
 * Row model for the dope sheet and curve view: summary, then per object (selected or pinned):
 * property group -> property -> component (vector tracks). Rows know every track beneath them.
 */
import { findById, findComp, locate, resolveProperty, SETTINGS_ID, type Id, type PDDocument, type Track } from '../../core';

export type RowKind = 'summary' | 'layer' | 'object' | 'group' | 'prop' | 'comp' | 'effects' | 'effect';

export interface Row {
  id: string;
  kind: RowKind;
  depth: number;
  label: string;
  /** Every track at or beneath this row. */
  tracks: Track[];
  /** Leaf rows: the track. */
  track?: Track;
  target?: Id;
  /** Has children (collapsible). */
  parent: boolean;
  /** Curve colour (components X/Y/Z red/green/blue). */
  color: string;
  /** Layer rows: the layer whose drawings show as blocks (cel timing next to key timing). */
  layerId?: Id;
  /** Closed unless its id is in `collapsed` (the "Effects reaching this stroke" summary starts closed). */
  invertCollapse?: boolean;
}

const COMP = ['X', 'Y', 'Z', 'W'];
const COMP_COLORS = ['#e8564f', '#5cc46a', '#4f8de8', '#cccccc'];
const PALETTE = ['#f2b33d', '#59c3e0', '#d77be0', '#8fd16a', '#ef8a5a', '#a9a1ff', '#e0d45c'];

export function objectLabel(doc: PDDocument, id: Id): string {
  if (id === SETTINGS_ID) return 'Project';
  const hit = locate(doc, id);
  if (!hit) return id;
  const o = hit.object as { name?: string; id: string };
  if (hit.collection === 'strokes') return `Stroke ${doc.strokes.indexOf(o as never) + 1}`;
  // a comp clip: named after the comp it shows
  if (hit.collection === 'clips') return `Clip: ${o.name || findComp(doc, (o as { comp?: Id }).comp ?? '')?.name || id}`;
  return o.name ? String(o.name) : `${hit.collection.replace(/s$/, '')} ${id}`;
}

/** Label and group for a track path. Component tracks (`x.y.0`) report the component letter. */
export function describePath(doc: PDDocument, target: Id, path: string): { prop: string; label: string; group: string; comp: number } {
  // shape keys (core/tween/shapeKeys.ts): their own row; keys carry whole shapes (the Curves tab graphs their timing)
  if (path === 'shape') return { prop: path, label: 'Shape', group: 'Shape', comp: -1 };
  const m = /^(.*)\.(\d)$/.exec(path);
  let def = resolveProperty(doc, target, path)?.def;
  let comp = -1;
  let prop = path;
  if (m && !def) {
    const parent = resolveProperty(doc, target, m[1])?.def;
    if (parent?.type === 'vec3' || /transform\.[trs]$/.test(m[1])) {
      def = parent;
      comp = Number(m[2]);
      prop = m[1];
    }
  }
  const fallback = prop.split('.').slice(-1)[0];
  const tr = /transform\.([trs])$/.exec(prop);
  const label = def?.label ?? (tr ? { t: 'Position', r: 'Rotation', s: 'Scale' }[tr[1]]! : fallback);
  const group = def?.group ?? (prop.includes('.') ? prop.split('.')[0] : 'Properties');
  return { prop, label, group: group.charAt(0).toUpperCase() + group.slice(1), comp };
}

export interface RowOptions {
  objects: Id[];
  collapsed: ReadonlySet<string>;
  filter: string;
  /** Add a row per layer with more than one drawing (drawings as blocks). */
  layers?: boolean;
  /** Skip objects without tracks. */
  onlyKeyed?: boolean;
  /** Effects reaching a stroke (forces, fluids): a closed summary row under the stroke linking to them. */
  effectsFor?: (strokeId: Id) => { id: Id; label: string }[];
}

export function buildRows(doc: PDDocument, o: RowOptions): Row[] {
  const rows: Row[] = [];
  const filter = o.filter.trim().toLowerCase();
  const summary: Row = { id: 'summary', kind: 'summary', depth: 0, label: 'Summary', tracks: [], parent: false, color: '#ddd' };
  rows.push(summary);
  if (o.layers) {
    for (const l of doc.layers) {
      if (l.drawings.length < 2 || (l as { audio?: unknown }).audio) continue;
      rows.push({ id: `l:${l.id}`, kind: 'layer', depth: 0, label: l.name, tracks: [], parent: false, color: '#7aa7d8', layerId: l.id });
    }
  }
  let colorIx = 0;
  for (const target of o.objects) {
    if (target !== SETTINGS_ID && !findById(doc, target)) continue;
    const tracks = doc.tracks.filter((t) => t.target === target);
    const objRow: Row = { id: `o:${target}`, kind: 'object', depth: 0, label: objectLabel(doc, target), tracks: [], target, parent: true, color: '#ddd' };
    const groups = new Map<string, Map<string, { label: string; items: { comp: number; track: Track }[] }>>();
    for (const t of tracks) {
      const d = describePath(doc, target, t.path);
      if (filter && !`${d.label} ${t.path} ${d.group}`.toLowerCase().includes(filter)) continue;
      if (!groups.has(d.group)) groups.set(d.group, new Map());
      const g = groups.get(d.group)!;
      if (!g.has(d.prop)) g.set(d.prop, { label: d.label, items: [] });
      g.get(d.prop)!.items.push({ comp: d.comp, track: t });
    }
    if (!groups.size) {
      if (!filter && !o.onlyKeyed) {
        rows.push(objRow);
        pushEffects(target);
      }
      continue;
    }
    rows.push(objRow);
    const objCollapsed = o.collapsed.has(objRow.id);
    for (const [gname, props] of groups) {
      const gRow: Row = { id: `g:${target}:${gname}`, kind: 'group', depth: 1, label: gname, tracks: [], target, parent: true, color: '#ddd' };
      if (!objCollapsed) rows.push(gRow);
      for (const [prop, p] of props) {
        p.items.sort((a, b) => a.comp - b.comp);
        const single = p.items.length === 1 && p.items[0].comp < 0;
        const color = PALETTE[colorIx++ % PALETTE.length];
        const pRow: Row = {
          id: `p:${target}:${prop}`, kind: 'prop', depth: 2, label: p.label, tracks: p.items.map((x) => x.track), target,
          parent: !single, color, track: single ? p.items[0].track : undefined,
        };
        if (!objCollapsed && !o.collapsed.has(gRow.id)) rows.push(pRow);
        if (!single && !objCollapsed && !o.collapsed.has(gRow.id) && !o.collapsed.has(pRow.id)) {
          for (const it of p.items) {
            rows.push({
              id: `c:${it.track.id}`, kind: 'comp', depth: 3, label: it.comp >= 0 ? COMP[it.comp] : it.track.path, tracks: [it.track], track: it.track,
              target, parent: false, color: it.comp >= 0 ? COMP_COLORS[it.comp] : color,
            });
          }
        }
        gRow.tracks.push(...pRow.tracks);
      }
      objRow.tracks.push(...gRow.tracks);
    }
    summary.tracks.push(...objRow.tracks);
    pushEffects(target);
  }
  return rows;

  function pushEffects(target: Id) {
    if (!o.effectsFor || !doc.strokes.some((s) => s.id === target) || o.collapsed.has(`o:${target}`)) return;
    const fx = o.effectsFor(target);
    if (!fx.length) return;
    const head: Row = {
      id: `fx:${target}`, kind: 'effects', depth: 1, label: `Effects reaching this stroke (${fx.length})`, tracks: [], target, parent: true, color: '#c08cff', invertCollapse: true,
    };
    rows.push(head);
    for (const e of fx) {
      const tracks = doc.tracks.filter((t) => t.target === e.id);
      head.tracks.push(...tracks);
      if (o.collapsed.has(head.id)) rows.push({ id: `fx:${target}:${e.id}`, kind: 'effect', depth: 2, label: e.label, tracks, target: e.id, parent: false, color: '#c08cff' });
    }
  }
}

/** Distinct key times of a set of tracks (for summary dots), with the key ids at each time. */
export function keyTimes(tracks: Track[]): { t: number; ids: string[] }[] {
  const m = new Map<number, { t: number; ids: string[] }>();
  for (const tr of tracks) for (const k of tr.keys) {
    const q = Math.round(k.t * 1000);
    if (!m.has(q)) m.set(q, { t: k.t, ids: [] });
    if (k.id) m.get(q)!.ids.push(k.id);
  }
  return [...m.values()].sort((a, b) => a.t - b.t);
}

/** Interpolation colour of a key (by its out tangent). */
export function keyColor(k: { out?: string; weighted?: boolean; in?: string }): string {
  switch (k.out ?? 'autoClamped') {
    case 'linear': return '#5fa8ff';
    case 'stepped': return '#ff6a5f';
    case 'flat': return '#f2d24d';
    case 'free': return '#6fdc8c';
    case 'smooth': return '#7fe0d0';
    case 'auto': return '#e0e0e0';
    default: return '#bdbdbd';
  }
}
