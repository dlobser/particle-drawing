/**
 * Live link between the editor and Forge nodes (spec "forge" > Live editing): small document change
 * messages on a same-origin BroadcastChannel, never images.
 *
 *   editor  -> 'snapshot' (whole document) on start, on structural edits and when a node says 'hello'
 *   editor  -> 'patch'    (changed objects, settings, changed top-level fields) after ordinary edits
 *   node    -> 'hello'    (asks every editor for a snapshot: on start, and after a gap in versions)
 *
 * Every editor tab has a `session` id; versions count up per session. A node follows one session at
 * a time: a patch whose `base` is not the version it holds is dropped and answered with 'hello'.
 * Pure TypeScript (no DOM): the editor builds messages with `PatchBuilder`, nodes apply them with
 * `LinkReceiver` (both unit-tested).
 */
import { COLLECTIONS, type CollectionName, type Id, type PDDocument, type Settings } from '../core/types';
import { locate } from '../core/lookup';

export const LINK_CHANNEL = 'particle-drawing';

export interface SnapshotMessage {
  type: 'snapshot';
  session: string;
  version: number;
  /** Document title for display (file name when known). */
  title?: string;
  doc: PDDocument;
}
export interface PatchMessage {
  type: 'patch';
  session: string;
  version: number;
  /** Version this patch applies on top of. */
  base: number;
  settings?: Settings;
  /** Changed (or added) objects, whole. */
  objects?: { collection: CollectionName; object: Record<string, unknown> }[];
  removed?: Id[];
  /** Changed top-level fields that are not collections (drivers, exposed, bakes, ...). */
  top?: Record<string, unknown>;
}
export interface HelloMessage {
  type: 'hello';
  /** Session the node wants (omit for "anyone"). */
  session?: string;
}
/** The editor's current frame (optional; nodes may ignore it). */
export interface TimeMessage {
  type: 'time';
  session: string;
  frame: number;
}
export type LinkMessage = SnapshotMessage | PatchMessage | HelloMessage | TimeMessage;

const SKIP_TOP = new Set<string>(['format', 'version', 'settings', ...COLLECTIONS]);

export function isLinkMessage(m: unknown): m is LinkMessage {
  if (!m || typeof m !== 'object') return false;
  const t = (m as { type?: unknown }).type;
  return t === 'snapshot' || t === 'patch' || t === 'hello' || t === 'time';
}

/** Editor side: turns store changes into messages. Keeps the JSON of top-level fields to diff them. */
export class PatchBuilder {
  version = 0;
  private topJson = new Map<string, string>();
  constructor(readonly session: string) {}

  snapshot(doc: PDDocument, title?: string): SnapshotMessage {
    this.version++;
    this.rememberTop(doc);
    return { type: 'snapshot', session: this.session, version: this.version, title, doc: structuredClone(doc) };
  }

  private rememberTop(doc: PDDocument) {
    this.topJson.clear();
    for (const k of Object.keys(doc)) if (!SKIP_TOP.has(k)) this.topJson.set(k, JSON.stringify(doc[k]) ?? 'undefined');
  }

  /** A patch for these touched ids (null when nothing changed). */
  patch(doc: PDDocument, ids: Iterable<Id>): PatchMessage | null {
    const msg: PatchMessage = { type: 'patch', session: this.session, version: this.version + 1, base: this.version };
    const seen = new Set<Id>();
    for (const id of ids) {
      if (seen.has(id)) continue;
      seen.add(id);
      const loc = locate(doc, id);
      if (!loc) (msg.removed ??= []).push(id);
      else if (loc.collection === 'settings') msg.settings = structuredClone(doc.settings);
      // a clip (core/comps) travels inside its comp layer
      else if (loc.collection === 'clips') (msg.objects ??= []).push({ collection: 'layers', object: structuredClone(loc.layer) as unknown as Record<string, unknown> });
      else (msg.objects ??= []).push({ collection: loc.collection, object: structuredClone(loc.object) });
    }
    const keys = new Set([...Object.keys(doc).filter((k) => !SKIP_TOP.has(k)), ...this.topJson.keys()]);
    for (const k of keys) {
      const j = JSON.stringify(doc[k]) ?? 'undefined';
      if (this.topJson.get(k) === j) continue;
      this.topJson.set(k, j);
      (msg.top ??= {})[k] = doc[k] === undefined ? null : structuredClone(doc[k]);
    }
    if (!msg.settings && !msg.objects && !msg.removed && !msg.top) return null;
    this.version++;
    return msg;
  }
}

/** Apply a patch to a document without mutating it (untouched objects are shared). */
export function applyPatch(doc: PDDocument, p: PatchMessage): PDDocument {
  const out: PDDocument = { ...doc };
  if (p.settings) out.settings = structuredClone(p.settings);
  const copied = new Set<CollectionName>();
  const arr = (c: CollectionName) => {
    if (!copied.has(c)) {
      (out as Record<string, unknown>)[c] = [...(doc[c] as unknown[])];
      copied.add(c);
    }
    return out[c] as unknown as Record<string, unknown>[];
  };
  for (const { collection, object } of p.objects ?? []) {
    if (!COLLECTIONS.includes(collection)) continue;
    const a = arr(collection);
    const i = a.findIndex((o) => o.id === object.id);
    const copy = structuredClone(object);
    if (i >= 0) a[i] = copy;
    else a.push(copy);
  }
  if (p.removed?.length) {
    const gone = new Set(p.removed);
    for (const c of COLLECTIONS) {
      if (!(doc[c] as unknown as { id: Id }[]).some((o) => gone.has(o.id))) continue;
      (out as Record<string, unknown>)[c] = (out[c] as unknown as { id: Id }[]).filter((o) => !gone.has(o.id));
    }
  }
  for (const [k, v] of Object.entries(p.top ?? {})) {
    if (SKIP_TOP.has(k)) continue;
    if (v === null) delete (out as Record<string, unknown>)[k];
    else (out as Record<string, unknown>)[k] = structuredClone(v);
  }
  return out;
}

export interface ReceiveResult {
  /** The new document, when the message changed it. */
  doc?: PDDocument;
  /** The receiver needs a snapshot (send 'hello'). */
  hello?: HelloMessage;
  /** Frame reported by the editor. */
  frame?: number;
}

/** Node side: follows one editor session and applies its messages in order. */
export class LinkReceiver {
  session: string | null = null;
  version = -1;
  title?: string;

  receive(doc: PDDocument | null, m: LinkMessage): ReceiveResult {
    switch (m.type) {
      case 'snapshot':
        this.session = m.session;
        this.version = m.version;
        this.title = m.title;
        return { doc: m.doc };
      case 'patch':
        if (!doc || m.session !== this.session || m.base !== this.version) {
          // another tab, or we missed something: ask for the whole document
          if (m.session === this.session || this.session === null) return { hello: { type: 'hello', session: m.session } };
          return {};
        }
        this.version = m.version;
        return { doc: applyPatch(doc, m) };
      case 'time':
        return m.session === this.session ? { frame: m.frame } : {};
      default:
        return {};
    }
  }
}
