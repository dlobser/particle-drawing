/**
 * Animate On setup records and the run / redo / clear operations (spec "drawon": Redo).
 *
 * Each run stores `{ id, strokes, settings, keys }` in `doc.animateOn` (top-level array, kept by
 * the serialiser like any unknown field). `keys` lists the generated key ids with the time/value
 * they were written at, so a later run can tell which keys the artist changed or added by hand.
 * Every operation here is one undo step (`animateOnEdit` snapshots tracks, records and the
 * strokes' reveal blocks).
 */
import { newId, type Command, type Id, type PDDocument, type Stroke } from '../../core';
import { clone } from '../../core/path';
import { markStructureChanged } from '../../core/lookup';
import type { Keyframe } from '../../curves/keyframes';
import { planAnimateOn, type AnimateOnSettings, type PlanContext, type PlannedStroke, type StrokeFacts } from './plan';

export const HEAD_PATH = 'reveal.head';

export interface GeneratedKey {
  id: string;
  target: Id;
  t: number;
  v: number;
}

export interface SetupRecord {
  id: Id;
  strokes: Id[];
  settings: AnimateOnSettings;
  keys: GeneratedKey[];
}

export const getRecords = (doc: PDDocument): SetupRecord[] => (Array.isArray(doc.animateOn) ? (doc.animateOn as SetupRecord[]) : []);

function setRecords(doc: PDDocument, recs: SetupRecord[]) {
  if (recs.length) doc.animateOn = recs;
  else delete doc.animateOn;
}

/** The most recent record covering any of these strokes (exact stroke-set match preferred). */
export function findRecordFor(doc: PDDocument, strokeIds: Id[]): SetupRecord | undefined {
  const set = new Set(strokeIds);
  const recs = getRecords(doc);
  const exact = [...recs].reverse().find((r) => r.strokes.length === set.size && r.strokes.every((s) => set.has(s)));
  return exact ?? [...recs].reverse().find((r) => r.strokes.some((s) => set.has(s)));
}

export interface HandEdit {
  target: Id;
  keyId?: string;
  t: number;
  v: number;
  kind: 'changed' | 'added';
}

/** Keys on the head tracks of these strokes that were changed or added by hand since generation. */
export function findHandEdits(doc: PDDocument, strokeIds: Id[]): HandEdit[] {
  const gen = new Map<string, GeneratedKey>();
  for (const r of getRecords(doc)) for (const k of r.keys) gen.set(k.id, k);
  const out: HandEdit[] = [];
  for (const tr of doc.tracks) {
    if (tr.path !== HEAD_PATH || !strokeIds.includes(tr.target)) continue;
    for (const k of tr.keys) {
      const g = k.id ? gen.get(k.id) : undefined;
      const v = typeof k.v === 'number' ? k.v : k.v[0];
      if (!g) out.push({ target: tr.target, keyId: k.id, t: k.t, v, kind: 'added' });
      else if (Math.abs(g.t - k.t) > 1e-6 || Math.abs(g.v - v) > 1e-6) out.push({ target: tr.target, keyId: k.id, t: k.t, v, kind: 'changed' });
    }
  }
  return out;
}

/** One undo step around an Animate On operation. */
export function animateOnEdit(label: string, strokeIds: Id[], fn: (doc: PDDocument) => void): Command {
  type Snap = { tracks: PDDocument['tracks']; records: unknown; reveals: Map<Id, unknown> };
  let before: Snap | null = null;
  let after: Snap | null = null;
  const take = (doc: PDDocument): Snap => ({
    tracks: clone(doc.tracks),
    records: clone(doc.animateOn),
    reveals: new Map(strokeIds.map((id) => [id, clone(doc.strokes.find((s) => s.id === id)?.reveal)])),
  });
  const put = (doc: PDDocument, s: Snap) => {
    doc.tracks.length = 0;
    doc.tracks.push(...clone(s.tracks));
    if (s.records === undefined) delete doc.animateOn;
    else doc.animateOn = clone(s.records);
    for (const [id, r] of s.reveals) {
      const st = doc.strokes.find((x) => x.id === id);
      if (!st) continue;
      if (r === undefined) delete st.reveal;
      else st.reveal = clone(r);
    }
    markStructureChanged(doc);
  };
  return {
    label,
    do(doc) {
      if (after) return put(doc, after);
      before = take(doc);
      fn(doc);
      markStructureChanged(doc);
      after = take(doc);
    },
    undo(doc) {
      if (before) put(doc, before);
    },
    touched: () => ({ ids: [...strokeIds], structural: true }),
  };
}

export interface RunOptions {
  /** replace: wipe keys from previous runs on these strokes; addAfter: keep and append. */
  mode: 'replace' | 'addAfter';
  /** Replace: also wipe keys changed/added by hand (default true). */
  wipeHandEdits: boolean;
}

/** Remove generated keys (and optionally hand edits) on these strokes' head tracks; drop their records. */
function wipe(doc: PDDocument, strokeIds: Id[], wipeHand: boolean) {
  const set = new Set(strokeIds);
  const recs = getRecords(doc);
  const genIds = new Set<string>();
  for (const r of recs) for (const k of r.keys) if (set.has(k.target)) genIds.add(k.id);
  const hand = new Set(findHandEdits(doc, strokeIds).map((h) => h.keyId));
  for (const tr of doc.tracks) {
    if (tr.path !== HEAD_PATH || !set.has(tr.target)) continue;
    tr.keys = tr.keys.filter((k) => {
      const isHand = hand.has(k.id);
      if (isHand) return !wipeHand;
      return !(k.id && genIds.has(k.id));
    });
  }
  const keep = doc.tracks.filter((t) => t.keys.length > 0 || t.path !== HEAD_PATH || !set.has(t.target));
  doc.tracks.length = 0;
  doc.tracks.push(...keep);
  // strip these strokes from records; drop empty records
  setRecords(
    doc,
    recs
      .map((r) => ({ ...r, strokes: r.strokes.filter((s) => !set.has(s)), keys: r.keys.filter((k) => !set.has(k.target)) }))
      .filter((r) => r.strokes.length > 0),
  );
}

/** Write planned keys and reveal settings, add a record. Mutates doc (wrap in animateOnEdit). */
export function writePlan(doc: PDDocument, plan: PlannedStroke[], settings: AnimateOnSettings): SetupRecord {
  const rec: SetupRecord = { id: newId('ao'), strokes: plan.map((p) => p.id), settings: clone(settings), keys: [] };
  for (const p of plan) {
    const stroke = doc.strokes.find((s) => s.id === p.id) as Stroke | undefined;
    if (!stroke) continue;
    stroke.reveal = { ...((stroke.reveal as Record<string, unknown>) ?? {}), ...clone(p.reveal), head: 1 };
    let tr = doc.tracks.find((t) => t.target === p.id && t.path === HEAD_PATH);
    if (!tr) {
      tr = { id: newId('tr'), target: p.id, path: HEAD_PATH, keys: [] };
      doc.tracks.push(tr);
    }
    for (const k of p.keys) {
      const key: Keyframe = { ...clone(k), id: newId('ky') };
      tr.keys = tr.keys.filter((x) => Math.abs(x.t - key.t) > 1e-6);
      tr.keys.push(key);
      rec.keys.push({ id: key.id!, target: p.id, t: key.t, v: key.v as number });
    }
    tr.keys.sort((a, b) => a.t - b.t);
  }
  setRecords(doc, [...getRecords(doc), rec]);
  return rec;
}

/** Last key time on the head tracks of these strokes (or -Infinity). */
export function lastHeadKey(doc: PDDocument, strokeIds: Id[]): number {
  let t = -Infinity;
  for (const tr of doc.tracks) if (tr.path === HEAD_PATH && strokeIds.includes(tr.target)) for (const k of tr.keys) t = Math.max(t, k.t);
  return t;
}

/** The whole run as one command. */
export function runAnimateOnCommand(facts: StrokeFacts[], settings: AnimateOnSettings, ctx: PlanContext, opt: RunOptions): Command {
  const ids = facts.map((f) => f.id);
  return animateOnEdit(opt.mode === 'replace' ? 'Animate On' : 'Animate On (add after)', ids, (doc) => {
    let c = ctx;
    let s = settings;
    if (opt.mode === 'replace') wipe(doc, ids, opt.wipeHandEdits);
    else {
      const last = lastHeadKey(doc, ids);
      if (Number.isFinite(last)) {
        c = { ...ctx, playhead: last + 1 };
        s = { ...settings, start: 'playhead', timing: settings.timing === 'fit' ? 'duration' : settings.timing };
      }
    }
    writePlan(doc, planAnimateOn(facts, s, c), settings);
  });
}

/** Clear Animate On: remove generated keys (and hand keys on head tracks) and show strokes fully. */
export function clearAnimateOnCommand(strokeIds: Id[]): Command {
  return animateOnEdit('Clear Animate On', strokeIds, (doc) => {
    wipe(doc, strokeIds, true);
    for (const id of strokeIds) {
      const st = doc.strokes.find((s) => s.id === id);
      if (st) delete st.reveal; // no reveal block = fully visible
    }
  });
}
