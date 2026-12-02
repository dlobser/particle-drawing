/**
 * Editor side of the Forge live link (forge-node/protocol.ts): document changes go out on the
 * same-origin BroadcastChannel 'particle-drawing' as small patches (touched objects), structural edits
 * and loads as whole snapshots; throttled. A node's 'hello' gets a snapshot. Off by default; the
 * Forge panel switches it on (remembered in localStorage 'pd.forgeLink').
 */
import { create } from 'zustand';
import type { Id } from '../../core';
import { LINK_CHANNEL, PatchBuilder, isLinkMessage } from '../../forge-node/protocol';
import { docStore } from '../state/session';

const PATCH_MS = 60;
const SNAPSHOT_MS = 250;
const PREF = 'pd.forgeLink';

export const useForgeLink = create<{ on: boolean; sent: number; hellos: number; lastSent: number }>(() => ({ on: false, sent: 0, hellos: 0, lastSent: 0 }));

let channel: BroadcastChannel | null = null;
let builder: PatchBuilder | null = null;
let unsub: (() => void) | null = null;
let pending = new Set<Id>();
let needSnapshot = false;
let timer: ReturnType<typeof setTimeout> | null = null;

function post(m: unknown) {
  if (!channel) return;
  channel.postMessage(m);
  useForgeLink.setState((s) => ({ sent: s.sent + 1, lastSent: Date.now() }));
}

function flush() {
  timer = null;
  if (!channel || !builder) return;
  if (needSnapshot) {
    needSnapshot = false;
    pending = new Set();
    post(builder.snapshot(docStore.doc, (docStore.doc.settings.title as string | undefined) ?? 'editor'));
    return;
  }
  const ids = pending;
  pending = new Set();
  const p = builder.patch(docStore.doc, ids);
  if (p) post(p);
}

function schedule(ms: number) {
  if (!timer) timer = setTimeout(flush, ms);
}

export function setForgeLink(on: boolean) {
  try { localStorage.setItem(PREF, on ? '1' : '0'); } catch { /* private mode */ }
  if (on === !!channel) return;
  if (!on) {
    unsub?.();
    unsub = null;
    channel?.close();
    channel = null;
    if (timer) clearTimeout(timer);
    timer = null;
    useForgeLink.setState({ on: false });
    return;
  }
  if (typeof BroadcastChannel === 'undefined') return;
  channel = new BroadcastChannel(LINK_CHANNEL);
  builder = new PatchBuilder(`ed-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`);
  channel.onmessage = (e) => {
    if (!isLinkMessage(e.data) || e.data.type !== 'hello') return;
    if (e.data.session && e.data.session !== builder?.session) return;
    useForgeLink.setState((s) => ({ hellos: s.hellos + 1 }));
    needSnapshot = true;
    schedule(0);
  };
  unsub = docStore.subscribe((c) => {
    if (c.reset || c.structural) {
      needSnapshot = true;
      schedule(SNAPSHOT_MS);
    } else {
      for (const id of c.ids) pending.add(id);
      schedule(PATCH_MS);
    }
  });
  needSnapshot = true;
  schedule(0);
  useForgeLink.setState({ on: true });
}

/** Restore the saved preference (called once by the Forge panel module). */
export function restoreForgeLink() {
  try { if (localStorage.getItem(PREF) === '1') setForgeLink(true); } catch { /* ignore */ }
}
