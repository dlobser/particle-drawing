/**
 * At most one manipulator update per animation frame: the first pointer move of a frame is applied
 * at once, later ones in the same frame replace each other and the latest runs on the next frame.
 * Each update must be absolute (computed from the drag start), never relative to the previous
 * update: dropped intermediate moves are then harmless, and `flushCoalesced` on pointer up lands the
 * drag exactly where the pointer was released.
 */
let pending: (() => void) | null = null;
let busyThisFrame = false;
let raf = 0;

function schedule() {
  if (raf) return;
  raf = requestAnimationFrame(() => {
    raf = 0;
    const fn = pending;
    pending = null;
    busyThisFrame = false;
    if (fn) {
      fn();
      busyThisFrame = true;
      schedule();
    }
  });
}

/** Run `fn` now if nothing ran this frame, else keep only the latest `fn` for the next frame. */
export function coalesce(fn: () => void) {
  if (!busyThisFrame) {
    busyThisFrame = true;
    fn();
    schedule();
    return;
  }
  pending = fn;
  schedule();
}

/** Apply a waiting update now (pointer up, cancel). */
export function flushCoalesced() {
  const fn = pending;
  pending = null;
  fn?.();
}

/** Drop a waiting update (Escape). */
export function dropCoalesced() {
  pending = null;
}
