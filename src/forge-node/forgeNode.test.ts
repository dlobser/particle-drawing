import { describe, expect, it } from 'vitest';
import { createDocument } from '../core/defaults';
import { SETTINGS_ID, type PDDocument, type Stroke } from '../core/types';
import { changedIds, exposedList, uniqueExposedName, withExposedOverrides } from '../core/exposed';
import { evaluateScene } from '../engine/evaluate';
import { DEPTH_EMPTY, idCode, packDepth, packId, strokeIdForCode, unpackDepth, unpackId } from '../engine/passes/depthPack';
import { AUX_SEG_FLOATS, buildAuxSegments } from '../engine/passes/auxPasses';
import { SAMPLE_FLOATS, S_ARC, S_POS, S_WIDTH } from '../engine/bake/layout';
import { LinkReceiver, PatchBuilder, applyPatch } from './protocol';

function docWithStroke(): { doc: PDDocument; stroke: Stroke } {
  const doc = createDocument();
  const stroke = {
    id: 's1', kind: 'ink', surface: doc.nodes.find((n) => n.type === 'surface')?.id ?? '', look: doc.settings.defaultLook,
    color: [1, 0, 0, 1], seed: 1, curve: { type: 'bezier', closed: false, count: 0, points: [] }, channels: {},
    width: 10,
  } as unknown as Stroke;
  doc.strokes.push(stroke);
  doc.layers[0].drawings[0].strokes.push(stroke.id);
  return { doc, stroke };
}

describe('depth packing', () => {
  it('round-trips within one 16-bit step and maps near to white', () => {
    const near = 100, far = 5000, step = (far - near) / 65535;
    for (const z of [100, 101.3, 777.7, 2500, 4999.9, 5000]) {
      const [r, g, b, a] = packDepth(z, near, far);
      expect(b).toBe(255);
      expect(a).toBe(255);
      expect(Math.abs(unpackDepth(r, g, b, near, far) - z)).toBeLessThanOrEqual(step / 2 + 1e-9);
    }
    expect(packDepth(near, near, far).slice(0, 2)).toEqual([255, 255]);
    expect(packDepth(far, near, far).slice(0, 2)).toEqual([0, 0]);
  });
  it('clamps outside the range and marks empty pixels', () => {
    expect(packDepth(10, 100, 200)).toEqual(packDepth(100, 100, 200));
    expect(packDepth(1e9, 100, 200)).toEqual(packDepth(200, 100, 200));
    expect(packDepth(Infinity, 0, 1)).toEqual([...DEPTH_EMPTY]);
    expect(unpackDepth(0, 0, 0, 0, 1)).toBe(Infinity);
  });
  it('R alone orders depth (coarse 8-bit depth)', () => {
    const a = packDepth(1000, 0, 4000)[0], b = packDepth(3000, 0, 4000)[0];
    expect(a).toBeGreaterThan(b);
  });
});

describe('stroke id codes', () => {
  it('are 24-bit, never 0, and round-trip through RGBA', () => {
    for (const id of ['s1', 'stroke-abc', 'x'.repeat(40), '']) {
      const c = idCode(id);
      expect(c).toBeGreaterThan(0);
      expect(c).toBeLessThan(1 << 24);
      const [r, g, b, a] = packId(c);
      expect(unpackId(r, g, b, a)).toBe(c);
    }
    expect(packId(0)).toEqual([0, 0, 0, 0]);
    expect(unpackId(5, 5, 5, 0)).toBe(0);
    expect(strokeIdForCode(idCode('b'), ['a', 'b', 'c'])).toBe('b');
    expect(strokeIdForCode(0, ['a'])).toBe(null);
  });
});

describe('aux pass segments', () => {
  const baked = (n: number) => {
    const data = new Float32Array(n * SAMPLE_FLOATS);
    for (let i = 0; i < n; i++) {
      data[i * SAMPLE_FLOATS + S_POS] = i * 10;
      data[i * SAMPLE_FLOATS + S_WIDTH] = 4;
      data[i * SAMPLE_FLOATS + S_ARC] = i * 10;
    }
    return data;
  };
  const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 5, 0, 0, 1];
  it('makes one segment per sample pair, model applied, id code attached', () => {
    const { stroke } = docWithStroke();
    const segs = buildAuxSegments([{ id: 's1', data: baked(5), count: 5, model: I }], new Map([['s1', stroke]]), 0);
    expect(segs.length / AUX_SEG_FLOATS).toBe(4);
    expect(segs[0]).toBe(5);
    expect(segs[4]).toBe(15);
    expect(new Uint32Array(segs.buffer, segs.byteOffset, segs.length)[8]).toBe(idCode('s1'));
  });
  it('drops samples hidden by draw-on', () => {
    const { stroke } = docWithStroke();
    const half = { ...stroke, reveal: { mode: 'whole', head: 0.5 } } as unknown as Stroke;
    const segs = buildAuxSegments([{ id: 's1', data: baked(11), count: 11, model: I }], new Map([['s1', half]]), 0);
    // visible: u <= 0.5 (the head's own sample may fade to zero opacity with the reveal shape)
    const n = segs.length / AUX_SEG_FLOATS;
    expect(n).toBeGreaterThanOrEqual(4);
    expect(n).toBeLessThanOrEqual(5);
    for (let k = 0; k < n; k++) expect(segs[k * AUX_SEG_FLOATS + 4]).toBeLessThanOrEqual(55);
    const none = { ...stroke, reveal: { mode: 'whole', head: 0 } } as unknown as Stroke;
    expect(buildAuxSegments([{ id: 's1', data: baked(11), count: 11, model: I }], new Map([['s1', none]]), 0).length).toBe(0);
  });
});

describe('exposed parameters', () => {
  it('override the evaluated value, replacing keys and drivers of that property only', () => {
    const { doc } = docWithStroke();
    doc.tracks.push({ id: 't1', target: 's1', path: 'reveal.head', keys: [{ t: 0, v: 0 }, { t: 10, v: 1 }] });
    doc.tracks.push({ id: 't2', target: 's1', path: 'width', keys: [{ t: 0, v: 3 }, { t: 10, v: 7 }] });
    doc.exposed = [{ name: 'head', target: 's1', path: 'reveal.head', min: 0, max: 1 }];
    expect(exposedList(doc)).toHaveLength(1);
    const read = (d: PDDocument, t: number) => evaluateScene(d, t).strokes[0].stroke as unknown as { reveal?: { head: number }; width: number };
    expect(read(doc, 5).reveal?.head).toBeCloseTo(0.5);
    const o = withExposedOverrides(doc, { head: 0.25 });
    expect(read(o, 5).reveal?.head).toBeCloseTo(0.25);
    expect(read(o, 8).reveal?.head).toBeCloseTo(0.25);
    expect(read(o, 5).width).toBeCloseTo(5); // other tracks still play
    expect(withExposedOverrides(doc, { head: 7 }).strokes[0]).toMatchObject({ reveal: { head: 1 } }); // clamped
    // the source document is untouched and unrelated objects are shared
    expect(doc.tracks).toHaveLength(2);
    expect(o.looks).toBe(doc.looks);
    expect(withExposedOverrides(doc, {})).toBe(doc);
    expect(withExposedOverrides(doc, { head: NaN })).toBe(doc);
  });
  it('can drive settings and report changed ids by identity', () => {
    const { doc } = docWithStroke();
    doc.exposed = [{ name: 'fps', target: SETTINGS_ID, path: 'fps' }];
    const o = withExposedOverrides(doc, { fps: 30 });
    expect(o.settings.fps).toBe(30);
    expect(doc.settings.fps).not.toBe(30);
    expect(changedIds(doc, o)).toEqual({ ids: [SETTINGS_ID], structural: false });
  });
  it('makes unique names', () => {
    const { doc } = docWithStroke();
    doc.exposed = [{ name: 'Strength', target: 's1', path: 'width' }];
    expect(uniqueExposedName(doc, 'Strength')).toBe('Strength 2');
    expect(uniqueExposedName(doc, 'a/b?')).toBe('a b');
  });
});

describe('live link messages', () => {
  it('patches carry changed objects, removals and top-level fields; receivers follow versions', () => {
    const { doc } = docWithStroke();
    const b = new PatchBuilder('ed1');
    const rx = new LinkReceiver();
    let node: PDDocument | null = null;
    node = rx.receive(node, b.snapshot(doc)).doc!;
    expect(node.strokes[0].id).toBe('s1');
    expect(node).not.toBe(doc);

    (doc.strokes[0] as Record<string, unknown>).width = 42;
    doc.exposed = [{ name: 'w', target: 's1', path: 'width' }];
    const p1 = b.patch(doc, ['s1'])!;
    expect(p1.objects).toHaveLength(1);
    expect(p1.top).toHaveProperty('exposed');
    const r1 = rx.receive(node, p1);
    expect((r1.doc!.strokes[0] as Record<string, unknown>).width).toBe(42);
    expect(r1.doc!.looks).toBe(node.looks);
    expect(r1.doc!.exposed).toEqual(doc.exposed);
    node = r1.doc!;

    // nothing changed: no message
    expect(b.patch(doc, [])).toBeNull();

    // a missed patch asks for a snapshot
    (doc.settings as Record<string, unknown>).fps = 12;
    const lost = b.patch(doc, [SETTINGS_ID])!;
    expect(lost.settings?.fps).toBe(12);
    doc.strokes.splice(0, 1);
    const p3 = b.patch(doc, ['s1'])!;
    expect(p3.removed).toEqual(['s1']);
    expect(rx.receive(node, p3)).toEqual({ hello: { type: 'hello', session: 'ed1' } });
    const r3 = rx.receive(node, lost);
    expect(r3.doc!.settings.fps).toBe(12);
    expect(rx.receive(r3.doc!, p3).doc!.strokes).toHaveLength(0);
    // another editor's patches are ignored
    expect(rx.receive(node, { ...p3, session: 'other', base: 0 })).toEqual({});
  });
  it('applyPatch adds unknown objects and deletes top-level fields sent as null', () => {
    const { doc } = docWithStroke();
    doc.extraThing = [1];
    const out = applyPatch(doc, { type: 'patch', session: 's', version: 1, base: 0, objects: [{ collection: 'curves', object: { id: 'c9', curve: {} } }], top: { extraThing: null } });
    expect(out.curves.some((c) => c.id === 'c9')).toBe(true);
    expect(doc.curves.some((c) => c.id === 'c9')).toBe(false);
    expect('extraThing' in out).toBe(false);
  });
});
