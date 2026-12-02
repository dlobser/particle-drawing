import { unzlibSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { createDocument } from '../../core';
import { fitScale, viewMatrix2D } from '../../engine/camera';
import { encodeWav } from './audio';
import { Accumulator, linearToSrgb, srgbToLinear } from './color';
import { encodePng, pngInfo } from './png';
import { defaultRenderSettings, engineAccumulation, fileRenderOptions, frameFileName, frameList, outputSize, renderSummary, sampleTimes } from './settings';
import { planTiles, tileView } from './tiles';

describe('render settings', () => {
  const doc = createDocument({ width: 1920, height: 1080, frames: 48 });
  it('frame lists for all / in-out / custom / current with step', () => {
    const s = defaultRenderSettings(doc);
    expect(frameList(s, doc)).toHaveLength(48);
    expect(frameList({ ...s, step: 4 }, doc)).toEqual([0, 4, 8, 12, 16, 20, 24, 28, 32, 36, 40, 44]);
    expect(frameList({ ...s, range: 'custom', customStart: 10, customEnd: 12 }, doc)).toEqual([10, 11, 12]);
    expect(frameList({ ...s, range: 'current' }, doc, 7)).toEqual([7]);
    doc.settings.rangeIn = 5;
    doc.settings.rangeOut = 6;
    expect(frameList({ ...s, range: 'inout' }, doc)).toEqual([5, 6]);
  });
  it('output sizes', () => {
    const s = defaultRenderSettings(doc);
    expect(outputSize(s, doc)).toEqual({ width: 1920, height: 1080 });
    expect(outputSize({ ...s, resolution: 'percent', percent: 50 }, doc)).toEqual({ width: 960, height: 540 });
    expect(outputSize({ ...s, resolution: 'preset', preset: 'uhd' }, doc)).toEqual({ width: 3840, height: 2160 });
  });
  it('deterministic sample times across the shutter', () => {
    expect(sampleTimes(10, { motionBlur: false, shutterAngle: 180, subframes: 4, passes: 1 })).toEqual([{ time: 10, passSeed: 0 }]);
    const t = sampleTimes(10, { motionBlur: true, shutterAngle: 180, subframes: 4, passes: 2 });
    expect(t).toHaveLength(8);
    expect(t.map((x) => x.time)).toEqual([9.8125, 9.8125, 9.9375, 9.9375, 10.0625, 10.0625, 10.1875, 10.1875]);
    expect(t.map((x) => x.passSeed)).toEqual([0, 1, 0, 1, 0, 1, 0, 1]);
  });
  it('engine accumulation: the project passes, x sub-frames spread over the shutter, centred on the frame', () => {
    expect(engineAccumulation(10, { motionBlur: false, shutterAngle: 180, subframes: 4 }, 3)).toEqual({ time: 10, accumulation: { passes: 3 } });
    const e = engineAccumulation(10, { motionBlur: true, shutterAngle: 180, subframes: 4 }, 1);
    expect(e.accumulation).toEqual({ passes: 4, spreadShutter: true, shutter: 0.5 });
    // engine pass k at time + shutter * k / N = the sub-frame times of sampleTimes
    const times = [0, 1, 2, 3].map((k) => e.time + ((e.accumulation.shutter ?? 0) * k) / e.accumulation.passes);
    expect(times).toEqual(sampleTimes(10, { motionBlur: true, shutterAngle: 180, subframes: 4, passes: 1 }).map((x) => x.time));
    expect(engineAccumulation(10, { motionBlur: true, shutterAngle: 180, subframes: 4 }, 16).accumulation.passes).toBe(64);
  });
  it('file render options: the project accumulation, every effect on, final quality', () => {
    const d = createDocument({ width: 1920, height: 1080, frames: 24 });
    const S = d.settings as unknown as Record<string, unknown>;
    S.accumulation = { passes: 16, combine: 'average', compensate: false, dotScale: 0.5, jitter: false, spreadShutter: true, shutter: 0.25, viewport: true };
    S.depth = { enabled: true, dof: { enabled: true, focusDistance: 1000 } };
    // a stale panel field from older saved settings must not win over the project
    const s = { ...defaultRenderSettings(d), passes: 1 } as ReturnType<typeof defaultRenderSettings>;
    const { time, options } = fileRenderOptions(5, s, d);
    expect(time).toBe(5);
    expect(options.accumulation?.passes).toBe(16);
    // combine / compensation / dot scale / jitter / the project's own shutter spread are left to the project
    for (const k of ['combine', 'compensate', 'dotScale', 'jitter', 'spreadShutter', 'shutter'] as const) expect(options.accumulation).not.toHaveProperty(k);
    expect(options).toMatchObject({ final: true, lod: false, ghosts: false });
    expect(options.passSeed).toBeUndefined();
    // nothing that would switch off depth effects, forces or bakes the project asked for
    expect(options).not.toHaveProperty('useBakes');
    expect(Object.keys(options).sort()).toEqual(['accumulation', 'clearColor', 'densityScale', 'final', 'ghosts', 'imageCache', 'lod', 'tessellation']);
    const u = renderSummary(s, d);
    expect(u).toMatchObject({ passes: 16, enginePasses: 16, combine: 'average', dof: true, width: 1920, height: 1080 });
    // render motion blur multiplies the project passes
    expect(fileRenderOptions(5, { ...s, motionBlur: true, subframes: 2 }, d).options.accumulation).toEqual({ passes: 32, spreadShutter: true, shutter: 0.5 });
  });
  it('file names from the template', () => {
    const s = defaultRenderSettings(doc);
    expect(frameFileName(s, { project: 'shot', camera: 'Render_Camera', pass: 'beauty', frame: 3 })).toBe('shot_Render_Camera_beauty.00003.png');
    expect(frameFileName({ ...s, format: 'jpg' }, { project: 'a', camera: 'c', pass: 'alpha', frame: 12 })).toBe('a_c_alpha.00012.jpg');
  });
});

describe('tiles', () => {
  it('cover the output exactly', () => {
    const tiles = planTiles(10000, 3000, 4096);
    expect(tiles).toHaveLength(3);
    expect(tiles.reduce((n, t) => n + t.w * t.h, 0)).toBe(10000 * 3000);
  });
  it('tile views map output px 1:1 onto the frame', () => {
    // single tile = whole output: frame corner (-1,-1 in frame NDC) lands on the canvas corner
    const v = tileView({ x: 0, y: 0, w: 1920, h: 1080 }, 1920, 1080, 1920, 1080);
    const s = { frameW: 1920, frameH: 1080, canvasW: 1920, canvasH: 1080 };
    expect(fitScale(s) * v.zoom).toBeCloseTo(1);
    const m = viewMatrix2D(v, s);
    expect(m[0] * -1 + m[12]).toBeCloseTo(-1);
    // right half tile: frame centre (0,0) maps to the tile's left edge (canvas NDC x = -1)
    const t2 = { x: 960, y: 0, w: 960, h: 1080 };
    const v2 = tileView(t2, 1920, 1080, 1920, 1080);
    const m2 = viewMatrix2D(v2, { frameW: 1920, frameH: 1080, canvasW: 960, canvasH: 1080 });
    expect(m2[12]).toBeCloseTo(-1);
    expect(m2[0]).toBeCloseTo(2); // frame NDC 1 -> canvas NDC +1
  });
});

describe('colour accumulation and PNG', () => {
  it('sRGB round trip', () => {
    for (const v of [0, 0.002, 0.2, 0.5, 1]) expect(linearToSrgb(srgbToLinear(v))).toBeCloseTo(v, 6);
  });
  it('averages samples in linear light and outputs straight or premultiplied alpha', () => {
    const acc = new Accumulator(1, 1);
    // white opaque + transparent = 50% white, straight colour stays white
    acc.addTile(new Uint8Array([255, 255, 255, 255]), 1, 1, 4, false, 0, 0, 1);
    acc.endSample();
    acc.addTile(new Uint8Array([0, 0, 0, 0]), 1, 1, 4, false, 0, 0, 1);
    acc.endSample();
    expect(Array.from(acc.output({ bits: 8, alpha: 'straight' }))).toEqual([255, 255, 255, 128]);
    expect(Array.from(acc.output({ bits: 8, alpha: 'premultiplied' }))).toEqual([128, 128, 128, 128]);
    // black over white background: linear mix 0.5 -> sRGB 188
    const acc2 = new Accumulator(1, 1);
    acc2.addTile(new Uint8Array([0, 0, 0, 255]), 1, 1, 4, true, 0, 0, 1);
    acc2.endSample();
    acc2.addTile(new Uint8Array([255, 255, 255, 255]), 1, 1, 4, true, 0, 0, 1);
    acc2.endSample();
    expect(acc2.output({ bits: 8, alpha: 'straight' })[0]).toBe(188);
    expect(acc2.output({ bits: 16, alpha: 'straight' })[0]).toBeGreaterThan(48000);
  });
  it('supersampling box-filters ss x ss source pixels', () => {
    const acc = new Accumulator(1, 1);
    acc.addTile(new Uint8Array([255, 0, 0, 255, 255, 0, 0, 255, 0, 0, 0, 0, 0, 0, 0, 0]), 2, 2, 8, false, 0, 0, 2);
    acc.endSample();
    const o = acc.output({ bits: 8, alpha: 'straight' });
    expect(Array.from(o)).toEqual([255, 0, 0, 128]);
  });
  it('encodes valid 8- and 16-bit PNGs', () => {
    const px16 = new Uint16Array([65535, 0, 0, 65535, 0, 32768, 0, 1000]);
    const png = encodePng(2, 1, px16);
    expect(pngInfo(png)).toEqual({ width: 2, height: 1, bitDepth: 16, colorType: 6 });
    // decode IDAT and undo the Sub filter
    const idatLen = new DataView(png.buffer).getUint32(33 + 13);
    const idat = png.subarray(33 + 13 + 8, 33 + 13 + 8 + idatLen);
    const raw = unzlibSync(idat);
    expect(raw[0]).toBe(1);
    const row = raw.subarray(1);
    for (let i = 8; i < row.length; i++) row[i] = (row[i] + row[i - 8]) & 0xff;
    expect((row[8 + 2] << 8) | row[8 + 3]).toBe(32768);
    expect((row[8 + 6] << 8) | row[8 + 7]).toBe(1000);
    expect(pngInfo(encodePng(3, 2, new Uint8Array(24)))).toMatchObject({ bitDepth: 8, width: 3, height: 2 });
  });
  it('writes a WAV header', () => {
    const wav = encodeWav({ sampleRate: 48000, channels: [new Float32Array([0, 1]), new Float32Array([0, -1])] });
    expect(new TextDecoder().decode(wav.subarray(0, 4))).toBe('RIFF');
    expect(wav.length).toBe(44 + 8);
    expect(new DataView(wav.buffer).getInt16(48, true)).toBe(32767);
  });
});
