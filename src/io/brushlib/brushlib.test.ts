import { describe, expect, it } from 'vitest';
import { createBrush, createDocument, createStyle } from '../../core';
import type { Look } from '../../core/types';
import { presetToJson } from '../presets';
import { memoryDirectory, FolderMirror } from './folder';
import { buildPreset, collisions, lookContentHash, planImport, presetFileName, presetFromAny, serialisePreset, type BrushPreset } from './format';
import { BrushLibrary, displayOrder, MemoryKV, reorder } from './library';
import { outdatedLooks, planLook } from './project';
import { dryBrushTexture, starterPresets } from './starters';
import { libraryToZip, presetsFromZip } from './zip';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function sample(name = 'Chalk'): BrushPreset {
  const doc = createDocument();
  doc.assets.push({ id: 'a1', name: 'grain', mime: 'image/png', dataUrl: PNG, file: 'assets/grain.png' });
  const look: Look = { id: 'lk1', name: 'Chalk', styles: [createStyle('particles', { profileA: doc.curves[0].id, profileB: doc.curves[1].id, sprite: 'a1' })], future: { x: 1 } };
  doc.looks.push(look);
  const brush = createBrush({ width: 12, color: [1, 0, 0, 1] });
  return buildPreset({
    name, brush: brush as unknown as Record<string, unknown>, look, curves: doc.curves, assets: doc.assets,
    pen: { stabiliser: 'heavy', stringLength: 40, pressureSmoothing: 0.3 }, wet: { wet: 0.2, push: 0.1 },
    include: { color: true }, tags: ['dry'],
  });
}

describe('brush preset format', () => {
  it('round-trips through .pdbrush text with embedded images, curves and unknown fields', () => {
    const p = sample();
    expect(p.curves).toHaveLength(2);
    expect(p.assets).toHaveLength(1);
    expect(p.assets[0].dataUrl).toBe(PNG);
    expect(p.assets[0].file).toBeUndefined(); // embedded: package paths mean nothing outside a package
    expect(p.color).toEqual([1, 0, 0, 1]);
    expect(p.data.color).toBeUndefined();
    const raw = JSON.parse(serialisePreset(p));
    raw.someFutureField = { keep: true };
    raw.look.styles[0].futureParam = 3;
    const back = presetFromAny(JSON.stringify(raw));
    expect(back.id).toBe(p.id);
    expect(back.data).toEqual(p.data);
    expect(back.pen).toEqual({ stabiliser: 'heavy', stringLength: 40, pressureSmoothing: 0.3 });
    expect(back.wet).toEqual({ wet: 0.2, push: 0.1 });
    expect(back.someFutureField).toEqual({ keep: true });
    expect((back.look!.styles[0] as Record<string, unknown>).futureParam).toBe(3);
    expect(back.look!.future).toEqual({ x: 1 });
    expect(back.assets[0].dataUrl).toBe(PNG);
    expect((back.data.dynamics as unknown[]).length).toBe(createBrush().dynamics.length);
    // a second round trip is identical
    expect(serialisePreset(presetFromAny(serialisePreset(back)))).toBe(serialisePreset(back));
  });

  it('colour is only kept when asked for', () => {
    const p = buildPreset({ name: 'x', brush: createBrush() as unknown as Record<string, unknown>, look: null, curves: [], assets: [] });
    expect(p.color).toBeUndefined();
    expect(p.include).toEqual({ color: false, symmetry: false, forces: false });
  });

  it('old v1 brush and Look presets still import', () => {
    const doc = createDocument();
    const v1brush = presetToJson('brush', { ...createBrush({ width: 33 }), name: 'Old brush' });
    const a = presetFromAny(v1brush, {}, 'Old brush.pdpreset.json');
    expect(a.name).toBe('Old brush');
    expect(a.data.width).toBe(33);
    expect(a.look).toBeNull();
    const v1look = presetToJson('look', doc.looks[0], doc);
    const b = presetFromAny(v1look, createBrush({ width: 7 }) as unknown as Record<string, unknown>);
    expect(b.look!.name).toBe(doc.looks[0].name);
    expect(b.curves.length).toBe(2);
    expect(b.data.width).toBe(7);
  });

  it('file names are safe and distinct per id', () => {
    const n = presetFileName({ id: 'bp_abc123', name: 'a/b:c*?' });
    expect(n).toMatch(/^[A-Za-z0-9 _.,()+=@#&'-]+\.pdbrush$/);
    expect(presetFileName({ id: 'bp_1', name: 'X' })).not.toBe(presetFileName({ id: 'bp_2', name: 'X' }));
  });
});

describe('Look content hash and project dedupe', () => {
  it('ignores ids and names, follows curve and asset content', () => {
    const p = sample();
    const h = lookContentHash(p.look!, p.curves, p.assets);
    const renamed = JSON.parse(JSON.stringify(p)) as BrushPreset;
    renamed.look!.id = 'other';
    renamed.look!.name = 'Other';
    renamed.curves[0].id = 'c_new';
    (renamed.look!.styles[0] as Record<string, unknown>).profileA = 'c_new';
    expect(lookContentHash(renamed.look!, renamed.curves, renamed.assets)).toBe(h);
    renamed.curves[0].keys[0][1] = 0.5;
    expect(lookContentHash(renamed.look!, renamed.curves, renamed.assets)).not.toBe(h);
  });

  it('using a preset twice adds its Look once; a changed library version is reported as outdated', () => {
    const doc = createDocument();
    const p = sample();
    const n0 = doc.looks.length;
    const plan = planLook(doc, p)!;
    expect(plan.kind).toBe('add');
    if (plan.kind !== 'add') return;
    doc.looks.push(plan.look);
    doc.curves.push(...plan.curves);
    doc.assets.push(...plan.assets);
    expect(doc.looks.length).toBe(n0 + 1);
    const again = planLook(doc, p)!;
    expect(again).toEqual({ kind: 'existing', lookId: plan.look.id });
    // same image is not added twice even for a different Look
    const p2 = JSON.parse(JSON.stringify(p)) as BrushPreset;
    (p2.look!.styles[0] as Record<string, unknown>).density = 3;
    const plan2 = planLook(doc, p2)!;
    expect(plan2.kind).toBe('add');
    if (plan2.kind === 'add') {
      expect(plan2.assets).toHaveLength(0);
      expect(plan2.outdated).toBe(plan.look.id);
    }
    expect(outdatedLooks(doc, p2).map((l) => l.id)).toEqual([plan.look.id]);
    expect(outdatedLooks(doc, p)).toEqual([]);
  });
});

describe('import collisions', () => {
  it('replace, keep both and skip', () => {
    const a = sample('A');
    const b = sample('B');
    const existing = [a];
    expect(collisions(existing.map((p) => p.id), [a, b])).toEqual([a.id]);
    const rep = planImport(existing, [a, b], 'replace');
    expect(rep.put.map((p) => p.id)).toEqual([a.id, b.id]);
    expect(rep.replaced).toEqual([a.id]);
    const both = planImport(existing, [a, b], 'keepBoth');
    expect(both.put).toHaveLength(2);
    expect(both.put[0].id).not.toBe(a.id);
    expect(both.put[0].name).toBe('A (2)');
    const skip = planImport(existing, [a, b], 'skip');
    expect(skip.put.map((p) => p.id)).toEqual([b.id]);
    expect(skip.skipped).toEqual([a.id]);
  });
});

describe('library storage', () => {
  it('persists through the KV store (a reload sees the same presets, order and recents)', async () => {
    const kv = new MemoryKV();
    const lib = new BrushLibrary(kv);
    await lib.load();
    const a = sample('A'), b = sample('B');
    await lib.put(a);
    await lib.put(b);
    await lib.markUsed(b.id);
    await lib.setOrder([b.id, a.id]);
    const again = new BrushLibrary(kv);
    await again.load();
    expect(again.presets.map((p) => p.name).sort()).toEqual(['A', 'B']);
    expect(again.meta.order).toEqual([b.id, a.id]);
    expect(again.meta.recent).toEqual([b.id]);
    expect(again.get(a.id)!.assets[0].dataUrl).toBe(PNG);
    await again.remove(a.id);
    const third = new BrushLibrary(kv);
    await third.load();
    expect(third.presets.map((p) => p.name)).toEqual(['B']);
  });

  it('mirrors to a folder and picks up files added, changed and removed outside the app (mocked directory handle)', async () => {
    const dir = memoryDirectory();
    const lib = new BrushLibrary(new MemoryKV());
    await lib.load();
    const a = sample('A');
    await lib.put(a); // saved before a folder was linked
    lib.setMirror(new FolderMirror(dir));
    let r = await lib.sync();
    expect(r.written).toBe(1);
    expect([...dir.files.keys()]).toEqual([presetFileName(a)]);
    const b = sample('B');
    await lib.put(b);
    expect(dir.files.size).toBe(2);

    // another machine drops a file in, and deletes A
    const c = sample('C');
    dir.files.set(presetFileName(c), serialisePreset(c));
    dir.files.delete(presetFileName(a));
    r = await lib.sync();
    expect(r.added).toBe(1);
    expect(r.removed).toBe(1);
    expect(lib.presets.map((p) => p.name).sort()).toEqual(['B', 'C']);

    // a newer copy of B edited elsewhere wins
    const b2 = JSON.parse(serialisePreset(b)) as BrushPreset;
    b2.name = 'B edited';
    b2.modified = new Date(Date.now() + 60000).toISOString();
    dir.files.set(presetFileName(b), JSON.stringify(b2));
    r = await lib.sync();
    expect(r.updated).toBe(1);
    expect(lib.get(b.id)!.name).toBe('B edited');

    // renaming in the app renames the file
    const cur = lib.get(b.id)!;
    cur.name = 'Renamed';
    await lib.put(cur);
    expect([...dir.files.keys()].some((n) => n.startsWith('Renamed'))).toBe(true);
    expect([...dir.files.keys()].some((n) => n.startsWith('B '))).toBe(false);

    // a copied file (same id) becomes its own brush
    dir.files.set('copy.pdbrush', dir.files.get(presetFileName(cur))!);
    r = await lib.sync();
    expect(lib.presets.filter((p) => p.name === 'Renamed')).toHaveLength(2);
    expect(new Set(lib.presets.map((p) => p.id)).size).toBe(lib.presets.length);

    // the library survives losing the browser store: a fresh library on the same folder gets everything back
    const fresh = new BrushLibrary(new MemoryKV());
    await fresh.load();
    fresh.setMirror(new FolderMirror(dir));
    await fresh.sync();
    expect(fresh.presets.map((p) => p.name).sort()).toEqual(lib.presets.map((p) => p.name).sort());
  });

  it('keeps working when the folder fails, and writes the pending brush on the next sync', async () => {
    const dir = memoryDirectory();
    const lib = new BrushLibrary(new MemoryKV());
    await lib.load();
    lib.setMirror(new FolderMirror(dir));
    const realGet = dir.getFileHandle;
    dir.getFileHandle = async () => {
      throw new Error('permission lost');
    };
    const a = sample('A');
    await lib.put(a);
    expect(lib.mirrorError).toMatch(/permission/);
    expect(lib.get(a.id)).toBeDefined();
    dir.getFileHandle = realGet;
    await lib.sync();
    expect(dir.files.size).toBe(1);
    expect(lib.presets).toHaveLength(1);
  });
});

describe('zip, starters, ordering', () => {
  it('library zip round trip', () => {
    const list = [sample('A'), sample('B')];
    const { presets, errors } = presetsFromZip(libraryToZip(list));
    expect(errors).toEqual([]);
    expect(presets.map((p) => p.id).sort()).toEqual(list.map((p) => p.id).sort());
    expect(presets[0].assets[0].dataUrl).toBe(PNG);
  });

  it('ships the owner brushes first, then the six starter brushes, self-contained, with a generated texture', () => {
    const s = starterPresets();
    expect(s.map((p) => p.name)).toEqual(['Oil', 'Chalk', 'Airbrush', 'Sumi', 'Pencil dust', 'Soft charcoal', 'Ink ribbon', 'Dry brush', 'Spray', 'Hairline']);
    for (const p of s) {
      expect(p.builtIn).toBe(true);
      expect(p.look).toBeTruthy();
      expect(presetFromAny(serialisePreset(p)).id).toBe(p.id);
    }
    const dry = s.find((p) => p.name === 'Dry brush')!;
    expect(dry.assets[0].dataUrl!.startsWith('data:image/png;base64,')).toBe(true);
    expect((dry.look!.styles[0] as Record<string, unknown>).tiling).toBe('byPoints');
    const png = dryBrushTexture(32, 8);
    expect([...png.slice(1, 4)].map((c) => String.fromCharCode(c)).join('')).toBe('PNG');
  });

  it('favourites first, then library order; reorder', () => {
    const [a, b, c] = [sample('A'), sample('B'), sample('C')];
    c.favourite = true;
    expect(displayOrder([a, b, c], [b.id, a.id, c.id]).map((p) => p.name)).toEqual(['C', 'B', 'A']);
    expect(reorder([a.id, b.id, c.id], [a.id, b.id, c.id], c.id, a.id)).toEqual([c.id, a.id, b.id]);
    expect(reorder([a.id, b.id, c.id], [a.id, b.id, c.id], a.id, null)).toEqual([b.id, c.id, a.id]);
  });
});
