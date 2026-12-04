/**
 * Fast viewport: while the user interacts (or always, in draft mode) the canvas draws a fraction of
 * the dots. With a target frame rate the fraction is automatic: it steps down only as far as the
 * measured frame cost needs, and back up when there is room. Pure, testable.
 */

/** When the viewport draws fewer dots. */
export type FastWhen = 'off' | 'moving' | 'interacting' | 'always';
export const FAST_WHEN: FastWhen[] = ['off', 'moving', 'interacting', 'always'];

/** Detail levels are half-stops: level k draws 2^(-k/2) of the dots. */
export const MAX_DETAIL_LEVEL = 11; // about 2 %
export const detailOf = (k: number): number => 2 ** (-Math.min(MAX_DETAIL_LEVEL, Math.max(0, k)) / 2);
/** Level whose detail is at or below `lod`. */
export const levelOf = (lod: number): number => Math.min(MAX_DETAIL_LEVEL, Math.max(0, Math.ceil(-2 * Math.log2(Math.max(1e-4, Math.min(1, lod))) - 1e-6)));

/** One measured canvas frame: cost in ms (start to GPU done) at the detail it was drawn with, taken at time t (ms). */
export interface FrameSample {
  ms: number;
  lod: number;
  t?: number;
}

/** Automatic detail: the level, and the last samples at two different details (to split fixed from per-dot cost). */
export interface DetailState {
  k: number;
  a?: FrameSample;
  b?: FrameSample;
}

/** A second sample older than this (ms) says nothing about the scene as it is now. */
const STALE_MS = 15000;
const sameDetail = (x: number, y: number) => Math.abs(Math.log2(x / y)) < 0.4;

/**
 * Next state from one frame sample and the frame budget (ms).
 *
 * With samples at two details the cost is split into a fixed part (per stroke, per frame) and a part
 * that scales with the dots, and the level is the most detail that fits the budget. When the fixed
 * part alone is over budget, fewer dots stop helping: the level stops where the dots cost a quarter
 * of the fixed part. With one detail only: over budget drops as far as needed if all of the cost
 * scaled with the dots, well under budget comes back up. At most 4 half-stops per sample.
 */
export function stepDetail(st: DetailState, s: FrameSample, budget: number): DetailState {
  const k = st.k;
  let a = st.a, b = st.b;
  if (a && !sameDetail(a.lod, s.lod)) b = a;
  a = s;
  if (b && (sameDetail(a.lod, b.lod) || (a.t ?? 0) - (b.t ?? 0) > STALE_MS)) b = undefined;
  const cur = detailOf(k);
  const atCurrent = s.lod <= cur * 1.01;
  const over = s.ms > budget * 1.15;
  const under = s.ms < budget * 0.9;
  let next = k;
  if (b) {
    const slope = (a.ms - b.ms) / (a.lod - b.lod);
    if (slope > 0) {
      const fixed = Math.max(0, a.ms - slope * a.lod);
      // most detail that fits; or, when the fixed part alone does not fit, where the dots stop mattering
      const fits = (kk: number) => (fixed < budget * 0.95 ? fixed + slope * detailOf(kk) <= budget * 0.95 : slope * detailOf(kk) <= fixed * 0.25);
      let want = MAX_DETAIL_LEVEL;
      for (let kk = 0; kk <= MAX_DETAIL_LEVEL; kk++) {
        if (fits(kk)) {
          want = kk;
          break;
        }
      }
      if (want > k && (over || !atCurrent)) next = Math.min(want, k + 4);
      else if (want < k && (under || fixed >= budget * 0.95)) next = Math.max(want, k - 4);
      // the split disagrees with what was just measured (the scene changed): start over from this sample
      else if ((over && atCurrent && fixed < budget * 0.95) || (s.ms < budget * 0.6 && k > 0)) b = undefined;
    } else if (!over && k > 0) next = k - 1; // the dots cost nothing measurable: more detail is free
  } else if (over) {
    const want = levelOf((s.lod * budget) / s.ms);
    next = Math.max(k + (atCurrent ? 1 : 0), Math.min(want, k + 4));
  } else if (s.ms < budget * 0.6 && k > 0 && s.lod >= cur * 0.99) {
    const up = Math.min(4, Math.max(1, Math.floor(2 * Math.log2((budget * 0.85) / Math.max(0.1, s.ms)))));
    next = Math.min(k - up, levelOf(s.lod));
  } else if (s.ms < budget * 0.8 && k > 0 && atCurrent) {
    next = k - 1; // some room and nothing known about the split: try one half-stop more
  }
  return { k: Math.min(MAX_DETAIL_LEVEL, Math.max(0, next)), a, b };
}
