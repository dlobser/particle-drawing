import { describe, expect, it } from 'vitest';
import { SIM_CHANNELS } from '../engine/fluid/cache';
import { toHalf } from '../engine/fluid/half';
import { decodeSim, encodeSim } from './sims.io';

describe('fluid sim files', () => {
  it('encode / decode round trip (sims/<id>.bin)', () => {
    const meta = { id: 'sim_x', w: 2, h: 2, simW: 2, simH: 2, start: 0, end: 1, step: 1, count: 2, domain: { surface: 'p', center: [0, 0] as [number, number], size: [10, 10] as [number, number] },
      backend: 'cpu' as const, staleFrom: null, bytes: 96, file: 'sims/sim_x.bin', created: 'now' };
    const data = new Uint16Array(2 * 2 * 2 * SIM_CHANNELS).map((_, i) => toHalf(i * 0.25));
    for (const level of [0, 1] as const) {
      const back = decodeSim(encodeSim({ meta, data }, level));
      expect(back.meta).toEqual(meta);
      expect(Array.from(back.data)).toEqual(Array.from(data));
    }
  });
});
