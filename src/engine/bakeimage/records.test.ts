import { describe, expect, it } from 'vitest';
import { createDocument, type Look } from '../../core';
import { paddedBytesPerRow, unpadRows } from '../gpu/readback';
import { bakedStrokeIds, bakesAtFrame, cameraKey, lookIsTimeVarying, readBakes, strokesForScope, type BakeRecord } from './records';

const rec = (id: string, frames: [number, number], strokes: string[]): BakeRecord => ({ id, layer: 'L', kind: 'view', scope: 'layer', strokes, frames, resolution: 1 });

describe('bake records', () => {
  it('reads doc.bakes defensively and filters by frame', () => {
    const doc = createDocument();
    expect(readBakes(doc)).toEqual([]);
    (doc as unknown as { bakes: unknown[] }).bakes = [rec('a', [0, 0], ['k1']), rec('b', [5, 9], ['k2', 'k3']), { junk: true }];
    const all = readBakes(doc);
    expect(all.map((b) => b.id)).toEqual(['a', 'b']);
    expect(bakesAtFrame(all, 0).map((b) => b.id)).toEqual(['a']);
    expect(bakesAtFrame(all, 7).map((b) => b.id)).toEqual(['b']);
    expect([...bakedStrokeIds(all)].sort()).toEqual(['k1', 'k2', 'k3']);
  });

  it('scopes pick the right strokes', () => {
    const sel = { selection: ['a', 'z'], layerStrokes: ['a', 'b'], allLayer: ['a', 'b', 'c'], groupStrokes: ['b', 'c', 'q'] };
    expect(strokesForScope('selection', sel)).toEqual(['a']);
    expect(strokesForScope('group', sel)).toEqual(['b', 'c']);
    expect(strokesForScope('drawing', sel)).toEqual(['a', 'b']);
    expect(strokesForScope('layer', sel)).toEqual(['a', 'b', 'c']);
  });

  it('time-varying looks make per-frame images; held grain does not', () => {
    const hold: Look = { id: 'l', name: 'l', styles: [{ type: 'particles' }] };
    expect(lookIsTimeVarying(hold)).toBe(false);
    expect(lookIsTimeVarying({ ...hold, styles: [{ type: 'particles', grain: { mode: 'boil' } }] })).toBe(true);
    expect(lookIsTimeVarying({ ...hold, styles: [{ type: 'ribbon', uScroll: 1 }] })).toBe(true);
    expect(lookIsTimeVarying({ ...hold, styles: [{ type: 'ribbon' }] })).toBe(false);
  });

  it('camera keys change with the camera only', () => {
    const I: number[] = Array.from({ length: 16 }, (_, i) => (i % 5 === 0 ? 1 : 0));
    const moved = [...I];
    moved[12] = 3;
    expect(cameraKey(I, I)).toBe(cameraKey([...I], [...I]));
    expect(cameraKey(moved, I)).not.toBe(cameraKey(I, I));
  });

  it('readback rows are padded to 256 bytes and unpadded exactly', () => {
    expect(paddedBytesPerRow(1, 4)).toBe(256);
    expect(paddedBytesPerRow(64, 4)).toBe(256);
    expect(paddedBytesPerRow(1554, 4)).toBe(6400);
    const w = 3, h = 2, stride = paddedBytesPerRow(w, 4);
    const padded = new Uint8Array(stride * h);
    for (let y = 0; y < h; y++) for (let i = 0; i < w * 4; i++) padded[y * stride + i] = y * 100 + i;
    const tight = unpadRows(padded, w, h, 4, stride);
    expect(tight.length).toBe(24);
    expect(tight[12]).toBe(100);
  });
});
