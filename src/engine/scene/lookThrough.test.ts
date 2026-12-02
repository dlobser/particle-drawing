import { describe, expect, it } from 'vitest';
import { createDocument, identityTransform, type SceneNode, type Settings } from '../../core';
import { evaluateScene } from '../evaluate';
import { frameView, sceneWithCamera } from '../frameCamera';
import { cycleLook, lookAtCamera, lookCameraId, looksAwayFromShot, resolveLook, wholeShotCuts } from './cameras';

const cam = (id: string, z = 1000): SceneNode => ({ id, type: 'camera', name: id, parent: null, transform: { ...identityTransform(), t: [0, 0, z] }, projection: 'perspective', focalLength: 35, focusDistance: 1000, aperture: 0, near: 1, far: 1e5 });
const grp: SceneNode = { id: 'g', type: 'group', name: 'g', parent: null, transform: identityTransform() };
const nodes = [grp, cam('A'), cam('B'), cam('C')];
const settings = (cuts: { t: number; camera: string }[]): Settings => ({ cameraCuts: cuts } as unknown as Settings);

describe('look through: resolving a pane camera', () => {
  const s = settings([{ t: 0, camera: 'A' }, { t: 10, camera: 'B' }]);
  it('shot follows the cuts', () => {
    expect(resolveLook('shot', nodes, s, 3)).toEqual({ kind: 'camera', id: 'A', shotId: 'A', followsShot: true });
    expect(resolveLook('shot', nodes, s, 12)).toEqual({ kind: 'camera', id: 'B', shotId: 'B', followsShot: true });
  });
  it('a chosen camera ignores the cuts but still reports the shot camera', () => {
    const r = resolveLook(lookAtCamera('C'), nodes, s, 12);
    expect(r).toEqual({ kind: 'camera', id: 'C', shotId: 'B', followsShot: false });
    expect(looksAwayFromShot(r)).toBe(true);
    // the same camera the shot uses at this frame is not "away"
    expect(looksAwayFromShot(resolveLook(lookAtCamera('B'), nodes, s, 12))).toBe(false);
    expect(looksAwayFromShot(resolveLook(lookAtCamera('B'), nodes, s, 3))).toBe(true);
  });
  it('a missing camera falls back to the shot; work stays work', () => {
    expect(resolveLook(lookAtCamera('gone'), nodes, s, 3)).toMatchObject({ id: 'A', followsShot: true });
    expect(resolveLook(lookAtCamera('g'), nodes, s, 3)).toMatchObject({ id: 'A', followsShot: true });
    expect(resolveLook('work', nodes, s, 3)).toEqual({ kind: 'work', shotId: 'A' });
    expect(resolveLook(undefined, nodes, settings([]), 3)).toMatchObject({ id: 'A', followsShot: true });
    expect(resolveLook('shot', [grp], settings([]), 3)).toEqual({ kind: 'camera', id: undefined, shotId: undefined, followsShot: true });
  });
  it('parses camera looks', () => {
    expect(lookCameraId('cam:X')).toBe('X');
    expect(lookCameraId('shot')).toBeNull();
    expect(lookCameraId('cam:')).toBeNull();
  });
  it('cycles cameras then the work camera, both directions', () => {
    const ids = ['A', 'B', 'C'];
    expect(cycleLook(resolveLook('shot', nodes, s, 3), ids, 1)).toBe('cam:B');
    expect(cycleLook(resolveLook('cam:C', nodes, s, 3), ids, 1)).toBe('work');
    expect(cycleLook(resolveLook('work', nodes, s, 3), ids, 1)).toBe('cam:A');
    expect(cycleLook(resolveLook('cam:A', nodes, s, 3), ids, -1)).toBe('work');
    expect(cycleLook(resolveLook('work', nodes, s, 3), ids, -1)).toBe('cam:C');
  });
});

describe('look through: whole-shot cut edit', () => {
  it('replaces every cut with one cut at the first frame', () => {
    expect(wholeShotCuts('C', 0)).toEqual([{ t: 0, camera: 'C' }]);
    const s = settings(wholeShotCuts('C', 0));
    for (const f of [0, 5, 50]) expect(resolveLook('shot', nodes, s, f)).toMatchObject({ id: 'C' });
  });
});

describe('look through: scene with another camera', () => {
  it('swaps the evaluated camera without touching the document', () => {
    const doc = createDocument();
    doc.nodes.push(cam('B', 4000));
    const before = JSON.stringify(doc.settings);
    const scene = evaluateScene(doc, 0);
    const shot = scene.camera!.node.id;
    expect(shot).not.toBe('B');
    const other = sceneWithCamera(scene, 'B');
    expect(other.camera!.node.id).toBe('B');
    expect(other.strokes).toBe(scene.strokes);
    expect(scene.camera!.node.id).toBe(shot);
    expect(sceneWithCamera(scene, 'nope')).toBe(scene);
    expect(sceneWithCamera(scene, undefined)).toBe(scene);
    // the frame view of the swapped scene is camera B's
    expect(frameView(other, 100, 100).camera.world[14]).toBeCloseTo(4000);
    expect(JSON.stringify(doc.settings)).toBe(before);
  });
});
