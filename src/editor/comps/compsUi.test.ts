import { beforeEach, describe, expect, it } from 'vitest';
import { addStroke, createDocument, findClip, isCompLayer, layerClips, newComp, switchComp, type Id, type Stroke } from '../../core';
import * as frameOps from '../frames/ops';
import * as T from '../frames/timeline';
import { buildTree, flatten } from '../outliner/model';
import { multiGroups } from '../panels/inspector.panel';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { addCompToTimeline, copyClips, goBack, openClip, pasteClips, placeRefusal, splitClipsAtPlayhead } from './ops';
import { pickedStroke, selectableId, strokeOnly } from './pick';
import { useCompsUi } from './state';

let inner: Id, main: Id;

beforeEach(() => {
  const doc = createDocument({ frames: 100 });
  docStore.replaceDocument(doc);
  const cmd = newComp({ name: 'Inner', frames: 30 });
  docStore.execute(cmd);
  inner = cmd.result!.id;
  main = docStore.doc.openComp!;
  useEditor.setState({ frame: 10, activeLayerId: docStore.doc.layers[0].id, selection: [] });
  useCompsUi.setState({ trail: [], trailTip: null, clipboard: null });
});

const compLayer = () => docStore.doc.layers.find(isCompLayer)!;

describe('comps editor', () => {
  it('adds a comp at the playhead on a new comp layer and selects the clip', () => {
    const id = addCompToTimeline(inner)!;
    const hit = findClip(docStore.doc, id)!;
    expect(isCompLayer(hit.layer)).toBe(true);
    expect(hit.clip).toMatchObject({ comp: inner, start: 10, length: 30 });
    expect(useEditor.getState().selection).toEqual([id]);
    expect(useEditor.getState().activeLayerId).toBe(hit.layer.id);
  });

  it('refuses to place a comp inside itself', () => {
    expect(placeRefusal(main)).toMatch(/cannot hold itself/);
    expect(addCompToTimeline(main)).toBeUndefined();
    expect(docStore.doc.layers.some(isCompLayer)).toBe(false);
  });

  it('a pick of a stroke drawn by a clip selects the clip', () => {
    const id = addCompToTimeline(inner)!;
    expect(selectableId(id)).toBe(id);
    expect(selectableId(`k123~c${id}`)).toBe(id);
    expect(selectableId('k123')).toBe('k123');
    expect(selectableId(null)).toBeNull();
  });

  it('stroke-only tools ignore clip picks; the eyedropper reads a clip instance from its own comp', () => {
    const id = addCompToTimeline(inner)!;
    // a stroke inside the inner comp
    docStore.execute(switchComp(inner));
    const l = docStore.doc.layers[0];
    const s = { id: 'kInner', kind: 'ink', surface: '', look: '', color: [0, 1, 0, 1], seed: 1, curve: { type: 'bezier', closed: false, count: 0, points: [] } } as unknown as Stroke;
    docStore.execute(addStroke(s, l.id, l.drawings[0].id));
    docStore.execute(switchComp(main));
    expect(strokeOnly(id)).toBeNull();
    expect(strokeOnly(`kInner~c${id}`)).toBeNull();
    expect(strokeOnly(null)).toBeNull();
    expect(pickedStroke(`kInner~c${id}`)?.color).toEqual([0, 1, 0, 1]);
    expect(pickedStroke(id)).toBeUndefined();
    expect(pickedStroke('nothing~cX')).toBeUndefined();
  });

  it('copy and paste clips lands them on free frames with new ids; split at the playhead', () => {
    const id = addCompToTimeline(inner)!;
    copyClips(false, [id]);
    // room after the clip: same layer
    pasteClips(40, compLayer().id);
    const clips = layerClips(compLayer());
    expect(clips.map((c) => c.start)).toEqual([10, 40]);
    expect(new Set(clips.map((c) => c.id)).size).toBe(2);
    // no room at frame 20: a new comp layer above, nothing overlaps
    pasteClips(20, compLayer().id);
    expect(docStore.doc.layers.filter(isCompLayer)).toHaveLength(2);
    expect(layerClips(compLayer())).toHaveLength(2);
    useEditor.setState({ frame: 15, selection: [id] });
    splitClipsAtPlayhead();
    expect(layerClips(compLayer())).toHaveLength(3);
  });

  it('opening a clip and going back returns to the frame where the clip shows', () => {
    const id = addCompToTimeline(inner)!;
    openClip(id, 25);
    expect(docStore.doc.openComp).toBe(inner);
    expect(useEditor.getState().frame).toBe(15);
    useEditor.getState().setFrame(5);
    goBack();
    expect(docStore.doc.openComp).toBe(main);
    expect(useEditor.getState().frame).toBe(15);
    expect(useCompsUi.getState().trail).toEqual([]);
    expect(useEditor.getState().selection).toEqual([id]);
  });

  it('drawing ops refuse a comp layer; a duplicated comp layer gets new clip ids', () => {
    const id = addCompToTimeline(inner)!;
    const before = JSON.stringify(compLayer());
    frameOps.newDrawingOp();
    expect(JSON.stringify(compLayer())).toBe(before);
    expect(useEditor.getState().message).toMatch(/comp layer/);
    expect(frameOps.refuseDrawingHere()).toBe(true);
    const d = docStore.doc;
    T.duplicateLayer(d, compLayer());
    const all = d.layers.filter(isCompLayer).flatMap(layerClips);
    expect(all).toHaveLength(2);
    expect(all.filter((c) => c.id === id)).toHaveLength(1);
  });

  it('outliner lists clips under comp layers; the inspector groups selected clips', () => {
    const id = addCompToTimeline(inner)!;
    const rows = flatten(buildTree(docStore.doc, { mode: 'layer', allDrawings: false, frame: 10 }), new Set());
    const row = rows.find((r) => r.item.kind === 'clip');
    expect(row?.item.id).toBe(id);
    expect(row?.item.label).toMatch(/^Inner @ 10/);
    expect(multiGroups(docStore.doc, [id])).toEqual([{ key: 'clip', title: '1 clip', ids: [id], owners: ['clip'] }]);
  });
});
