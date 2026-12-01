/**
 * Permanent ids. Every object in a document gets one at creation and keeps it forever
 * (across save/load, undo/redo, copy between documents). Format: <prefix><random base36>.
 */
const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';

function randomChars(n: number): string {
  const bytes = new Uint8Array(n);
  if (typeof globalThis.crypto?.getRandomValues === 'function') globalThis.crypto.getRandomValues(bytes);
  else for (let i = 0; i < n; i++) bytes[i] = Math.floor(Math.random() * 256);
  let s = '';
  for (let i = 0; i < n; i++) s += ALPHABET[bytes[i] % 36];
  return s;
}

/** Conventional prefixes: k stroke, L layer, d drawing, n node, lk look, crv curve, tr track, a asset. */
export function newId(prefix: string): string {
  return `${prefix}${randomChars(10)}`;
}

/** Random 31-bit seed for strokes. Determinism comes from storing it, not from how it was made. */
export function newSeed(): number {
  const b = new Uint32Array(1);
  if (typeof globalThis.crypto?.getRandomValues === 'function') globalThis.crypto.getRandomValues(b);
  else b[0] = Math.floor(Math.random() * 0xffffffff);
  return b[0] & 0x7fffffff;
}
