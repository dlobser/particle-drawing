/**
 * Lookup-table atlas: one f32 storage buffer holding 256-entry tables. Cross-section profiles are
 * stored as inverse-CDF tables. Table 0 is the built-in even profile (uniform across the width).
 */
import { LUT_SIZE, buildInverseCDF } from '../../curves/curve1d';
import { PROFILE_PRESETS } from '../../curves/presets';
import type { PDDocument } from '../../core/types';

export class LutAtlas {
  private index = new Map<string, number>();
  data = new Float32Array(LUT_SIZE);
  dirty = true;

  constructor() {
    this.data.set(buildInverseCDF(PROFILE_PRESETS.even), 0);
  }

  /** Rebuild every profile table from the document's curve assets. */
  rebuild(doc: PDDocument) {
    const tables: Float32Array[] = [buildInverseCDF(PROFILE_PRESETS.even)];
    this.index.clear();
    for (const c of doc.curves) {
      if (!c.keys?.length) continue;
      this.index.set(c.id, tables.length);
      tables.push(buildInverseCDF(c));
    }
    // built-in preset names also resolve ("centre", "edges"...)
    for (const [name, curve] of Object.entries(PROFILE_PRESETS)) {
      if (this.index.has(name)) continue;
      this.index.set(name, tables.length);
      tables.push(buildInverseCDF(curve));
    }
    this.data = new Float32Array(tables.length * LUT_SIZE);
    tables.forEach((t, i) => this.data.set(t, i * LUT_SIZE));
    this.dirty = true;
  }

  lookup(id: string | undefined): number {
    if (!id) return 0;
    return this.index.get(id) ?? 0;
  }
}
