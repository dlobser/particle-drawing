import { describe, expect, it } from 'vitest';
import {
  DocStore, addItem, addStroke, createDocument, findById, getProperty, listProperties, newId, parseDocument,
  readProperty, removeItems, serializeDocument, setProperty, mutate, createNode, nodeTypes, homePlaneDistance,
  fovYFromFocalLength, replaceObject, type Look, type Stroke, type DocChange, SETTINGS_ID, FORMAT_VERSION,
  loadDocument, DocumentFormatError, MIGRATIONS,
} from './index';

const makeStroke = (look: string, surface: string): Stroke => ({
  id: newId('k'), kind: 'ink', surface, look, color: [0, 0, 0, 1], seed: 7,
  curve: { type: 'bezier', closed: false, count: 2, points: [0, 0, 0, 0, 0, 0, 10, 0, 0, 30, 0, 0, 20, 0, 0, 30, 0, 0] },
  channels: { width: { keys: [[0, 4], [1, 4]] } },
});

function setup() {
  const doc = createDocument();
  const store = new DocStore(doc);
  const layer = doc.layers[0];
  return { doc, store, layer, drawing: layer.drawings[0] };
}

describe('document defaults', () => {
  it('has a camera, a home plane, a layer with a drawing and a default look', () => {
    const doc = createDocument();
    expect(doc.nodes.map((n) => n.type).sort()).toEqual(['camera', 'surface']);
    expect(doc.layers[0].drawings[0].length).toBe(doc.settings.frames);
    const look = findById<Look>(doc, doc.settings.defaultLook)!;
    expect(look.styles[0].type).toBe('particles');
    expect(look.styles[0].density).toBe(getProperty('style:particles', 'density')!.default);
    expect((look.styles[0].grain as { mode: string }).mode).toBe('hold');
  });

  it('places the camera so 1 unit = 1 px at the home plane', () => {
    const d = homePlaneDistance(35, 1080);
    const visibleHeight = 2 * d * Math.tan(fovYFromFocalLength(35) / 2);
    expect(visibleHeight).toBeCloseTo(1080, 6);
  });

  it('registers built-in node types', () => {
    // built-ins first (by order); feature files may register more types after them
    expect(nodeTypes.all().map((n) => n.id).slice(0, 4)).toEqual(['camera', 'group', 'surface', 'force']);
    const g = createNode('group', { name: 'Rig' });
    expect(g.type).toBe('group');
    expect(g.transform.s).toEqual([1, 1, 1]);
  });
});

describe('commands and history', () => {
  it('adds a stroke with undo/redo and notifies touched ids', () => {
    const { doc, store, layer, drawing } = setup();
    const changes: DocChange[] = [];
    store.subscribe((c) => changes.push(c));
    const s = makeStroke(doc.settings.defaultLook, doc.nodes[1].id);
    store.execute(addStroke(s, layer.id, drawing.id));
    expect(doc.strokes).toHaveLength(1);
    expect(drawing.strokes).toEqual([s.id]);
    expect(findById(doc, s.id)).toBe(s);
    expect([...changes[0].ids]).toContain(s.id);
    expect(changes[0].structural).toBe(true);
    store.undo();
    expect(doc.strokes).toHaveLength(0);
    expect(drawing.strokes).toEqual([]);
    expect(findById(doc, s.id)).toBeUndefined();
    store.redo();
    expect(drawing.strokes).toEqual([s.id]);
    expect(changes.map((c) => c.source)).toEqual(['do', 'undo', 'redo']);
  });

  it('set property by path, with undo', () => {
    const { doc, store } = setup();
    const lookId = doc.settings.defaultLook;
    store.execute(setProperty(lookId, 'styles.0.density', 2.5));
    expect(readProperty(doc, lookId, 'styles.0.density')).toBe(2.5);
    store.execute(setProperty(lookId, 'styles.0.grain.mode', 'boil'));
    expect(readProperty(doc, lookId, 'styles.0.grain.mode')).toBe('boil');
    store.undo();
    store.undo();
    expect(readProperty(doc, lookId, 'styles.0.density')).toBe(0.6);
  });

  it('clamps values to the registered range', () => {
    const { doc, store } = setup();
    store.execute(setProperty(doc.settings.defaultLook, 'styles.0.opacity', 5));
    expect(readProperty(doc, doc.settings.defaultLook, 'styles.0.opacity')).toBe(1);
  });

  it('coalesces a drag into one undo step', () => {
    const { doc, store } = setup();
    const id = doc.settings.defaultLook;
    store.beginGesture('Drag density');
    for (let i = 1; i <= 20; i++) store.execute(setProperty(id, 'styles.0.density', i / 10));
    store.endGesture();
    expect(store.history.entries).toHaveLength(1);
    expect(store.history.entries[0].label).toBe('Drag density');
    expect(readProperty(doc, id, 'styles.0.density')).toBe(2);
    store.undo();
    expect(readProperty(doc, id, 'styles.0.density')).toBe(0.6);
    store.redo();
    expect(readProperty(doc, id, 'styles.0.density')).toBe(2);
  });

  it('cancels a gesture back to the start', () => {
    const { doc, store } = setup();
    store.beginGesture('x');
    store.execute(setProperty(SETTINGS_ID, 'fps', 30));
    store.execute(setProperty(SETTINGS_ID, 'fps', 60));
    store.cancelGesture();
    expect(doc.settings.fps).toBe(24);
    expect(store.history.entries).toHaveLength(0);
  });

  it('mixed commands in a gesture undo in reverse order', () => {
    const { doc, store, layer, drawing } = setup();
    const s = makeStroke(doc.settings.defaultLook, doc.nodes[1].id);
    store.beginGesture('Draw and color');
    store.execute(addStroke(s, layer.id, drawing.id));
    store.execute(setProperty(s.id, 'color', [1, 0, 0, 1]));
    store.endGesture();
    store.undo();
    expect(doc.strokes).toHaveLength(0);
  });

  it('remove items restores positions and drawing membership', () => {
    const { doc, store, layer, drawing } = setup();
    const a = makeStroke(doc.settings.defaultLook, 's'), b = makeStroke(doc.settings.defaultLook, 's');
    store.execute(addStroke(a, layer.id, drawing.id));
    store.execute(addStroke(b, layer.id, drawing.id));
    store.execute(removeItems([a.id]));
    expect(drawing.strokes).toEqual([b.id]);
    store.undo();
    expect(drawing.strokes).toEqual([a.id, b.id]);
    expect(doc.strokes.map((s) => s.id)).toEqual([a.id, b.id]);
  });

  it('addItem, replaceObject and mutate', () => {
    const { doc, store } = setup();
    const look: Look = { id: newId('lk'), name: 'X', styles: [] };
    store.execute(addItem('looks', look));
    expect(findById(doc, look.id)).toBeDefined();
    store.execute(replaceObject({ ...look, name: 'Y' }));
    expect(findById<Look>(doc, look.id)!.name).toBe('Y');
    store.undo();
    expect(findById<Look>(doc, look.id)!.name).toBe('X');
    store.execute(mutate('rename', { ids: [look.id] }, (d) => (findById<Look>(d, look.id)!.name = 'Z'), (d) => (findById<Look>(d, look.id)!.name = 'X')));
    expect(findById<Look>(doc, look.id)!.name).toBe('Z');
    store.undo();
    expect(findById<Look>(doc, look.id)!.name).toBe('X');
  });

  it('redo stack clears on a new command', () => {
    const { store } = setup();
    store.execute(setProperty(SETTINGS_ID, 'fps', 30));
    store.undo();
    expect(store.history.canRedo).toBe(true);
    store.execute(setProperty(SETTINGS_ID, 'fps', 25));
    expect(store.history.canRedo).toBe(false);
  });
});

describe('property registry', () => {
  it('lists properties for an owner in declaration order', () => {
    const paths = listProperties('style:particles').map((p) => p.path);
    expect(paths.slice(0, 3)).toEqual(['enabled', 'density', 'dotSize']);
    expect(paths).toContain('grain.mode');
    expect(getProperty('style:particles', 'density')!.keyable).toBe(true);
  });

  it('resolves node-specific and generic node properties', () => {
    const { doc } = setup();
    const cam = doc.nodes.find((n) => n.type === 'camera')!;
    expect(readProperty(doc, cam.id, 'focalLength')).toBe(35);
    expect(readProperty(doc, cam.id, 'transform.r')).toEqual([0, 0, 0]);
    expect(readProperty(doc, SETTINGS_ID, 'width')).toBe(1920);
  });
});

describe('serialisation', () => {
  it('round-trips a document', () => {
    const { doc, store, layer, drawing } = setup();
    store.execute(addStroke(makeStroke(doc.settings.defaultLook, doc.nodes[1].id), layer.id, drawing.id));
    const text = serializeDocument(doc);
    const back = parseDocument(text);
    expect(serializeDocument(back)).toBe(text);
    expect(back.version).toBe(FORMAT_VERSION);
  });

  it('preserves unknown fields at every level', () => {
    const doc = createDocument();
    const raw = JSON.parse(serializeDocument(doc));
    raw.futureTopLevel = { a: 1 };
    raw.settings.futureSetting = 'x';
    raw.looks[0].styles[0].futureParam = [1, 2];
    raw.nodes[0].futureNodeField = true;
    const back = JSON.parse(serializeDocument(parseDocument(JSON.stringify(raw))));
    expect(back.futureTopLevel).toEqual({ a: 1 });
    expect(back.settings.futureSetting).toBe('x');
    expect(back.looks[0].styles[0].futureParam).toEqual([1, 2]);
    expect(back.nodes[0].futureNodeField).toBe(true);
  });

  it('fills missing fields and rejects other formats or newer majors', () => {
    const d = loadDocument({ format: 'particle-drawing', version: '1.0' });
    expect(d.layers.length).toBe(1);
    expect(d.looks.length).toBeGreaterThan(0);
    expect(() => parseDocument('{"format":"other"}')).toThrow(DocumentFormatError);
    expect(() => loadDocument({ format: 'particle-drawing', version: '9.0' })).toThrow(DocumentFormatError);
    expect(() => parseDocument('nope')).toThrow(DocumentFormatError);
  });

  it('runs migrations in order', () => {
    MIGRATIONS.push({ from: '0.9', to: '1.0', run: (d) => ({ ...d, migrated: true }) });
    try {
      const d = loadDocument({ format: 'particle-drawing', version: '0.9' });
      // 0.9 -> 1.0 (this test's step) -> 1.1 (comps: one comp, open and main)
      expect(d.version).toBe(FORMAT_VERSION);
      expect(d.migrated).toBe(true);
      expect(d.comps).toHaveLength(1);
      expect(d.openComp).toBe(d.comps![0].id);
    } finally {
      MIGRATIONS.pop();
    }
  });
});
