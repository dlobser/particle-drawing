import { describe, expect, it } from 'vitest';
import { createClip, createCompLayer, type CompLayer, type Layer } from '../../core';
import { clipMarks, clipsInRange, dropPlan, edgeTarget, groupMoveOffset, hitClip, moveTarget, parentFrameFor, snapTo, stretchLength } from './lanes';

const axis = { scrollX: 0, pxPerFrame: 10 };

function lane(...spans: [number, number][]): CompLayer {
  const l = createCompLayer('C');
  for (const [s, n] of spans) l.clips.push(createClip('cmpA', s, n));
  return l;
}
const drawingLayer = (): Layer => ({ id: 'Ld', name: 'D', visible: true, opacity: 1, drawings: [] });

describe('clip lanes: hit-testing', () => {
  const l = lane([10, 20], [30, 5]);
  it('finds the body and both edges', () => {
    expect(hitClip(l, 200, axis)?.zone).toBe('body');
    expect(hitClip(l, 200, axis)?.clip.start).toBe(10);
    expect(hitClip(l, 101, axis)?.zone).toBe('start');
    expect(hitClip(l, 98, axis)?.zone).toBe('start'); // just outside counts
    expect(hitClip(l, 297, axis)?.zone).toBe('end');
    expect(hitClip(l, 50, axis)).toBeNull();
  });
  it('touching clips: the nearer edge wins', () => {
    // clip 1 ends at 300 px, clip 2 starts at 300 px
    expect(hitClip(l, 301, axis)).toMatchObject({ zone: 'start', clip: { start: 30 } });
    expect(hitClip(l, 299, axis)).toMatchObject({ zone: 'end', clip: { start: 10 } });
  });
  it('a 1-frame clip keeps a body to grab', () => {
    const one = lane([5, 1]);
    expect(hitClip(one, 55, axis)?.zone).toBe('body');
    expect(hitClip(one, 50, axis)?.zone).toBe('start');
    expect(hitClip(one, 60, axis)?.zone).toBe('end');
  });
  it('box selection takes clips that intersect the frames', () => {
    expect(clipsInRange([l], 25, 31).map((c) => c.start)).toEqual([10, 30]);
    expect(clipsInRange([l], 0, 9)).toEqual([]);
    expect(clipsInRange([l], 30, 30).map((c) => c.start)).toEqual([30]);
  });
});

describe('clip lanes: drags', () => {
  it('snaps to a candidate within tolerance, else rounds', () => {
    expect(snapTo(11.4, [12], 1)).toEqual({ frame: 12, snapped: true });
    expect(snapTo(11.4, [20], 1)).toEqual({ frame: 11, snapped: false });
  });
  it('moves never overlap: the nearest free start', () => {
    const l = lane([0, 10], [20, 10]);
    const c = l.clips[0];
    expect(moveTarget(l, c, 3, [], 0)).toBe(3);
    // 15 would overlap the second clip (20..30): pushed back to 10
    expect(moveTarget(l, c, 15, [], 0)).toBe(10);
    // far right of it: free
    expect(moveTarget(l, c, 40, [], 0)).toBe(40);
  });
  it('snaps either edge of a moved clip', () => {
    const l = lane([0, 10]);
    const c = l.clips[0];
    expect(moveTarget(l, c, 48, [50], 3)).toBe(50); // start snaps
    expect(moveTarget(l, c, 38, [50], 3)).toBe(40); // end snaps to 50
  });
  it('moves a group by one offset or refuses', () => {
    const a = lane([0, 10], [30, 5]);
    const b = lane([5, 10]);
    const moving = [a.clips[0], b.clips[0]];
    expect(groupMoveOffset([a, b], moving, 4, [], 0)).toBe(4);
    expect(groupMoveOffset([a, b], moving, 25, [], 0)).toBeUndefined(); // a's first clip would hit a's second
  });
  it('edge and stretch targets', () => {
    const c = createClip('x', 10, 20);
    expect(edgeTarget(c, 'start', 4.4, [], 0)).toBe(14);
    expect(edgeTarget(c, 'end', -3, [], 0)).toBe(27);
    expect(stretchLength(c, 20, [], 0)).toBe(40);
    expect(stretchLength(c, -50, [], 0)).toBe(1);
  });
});

describe('clip lanes: dropping a comp', () => {
  const comp = lane([0, 10]);
  const draw = drawingLayer();
  const rows = [{ layer: comp }, { layer: draw }, {}];
  it('onto a comp layer: a clip at a free start', () => {
    expect(dropPlan(rows, 0, 12, 24, 20, 10)).toEqual({ kind: 'clip', layerId: comp.id, start: 20 });
    expect(dropPlan(rows, 0, 12, 24, 4, 10)).toEqual({ kind: 'clip', layerId: comp.id, start: 10 });
  });
  it('onto a drawing layer or a row boundary: a new comp layer', () => {
    expect(dropPlan(rows, 1, 12, 24, 3, 10)).toEqual({ kind: 'newLayer', aboveLayerId: draw.id, start: 3 });
    // top edge of the drawing row = between the comp layer (above) and the drawing layer (below)
    expect(dropPlan(rows, 1, 1, 24, 3, 10)).toEqual({ kind: 'newLayer', aboveLayerId: draw.id, start: 3 });
    // bottom edge of the comp row = the same boundary
    expect(dropPlan(rows, 0, 23, 24, 3, 10)).toEqual({ kind: 'newLayer', aboveLayerId: draw.id, start: 3 });
    // bottom edge of the lowest layer row: under everything
    expect(dropPlan(rows, 1, 23, 24, 3, 10)).toEqual({ kind: 'newLayer', atBottom: true, start: 3 });
  });
  it('onto empty space or an audio row: a new comp layer at the top', () => {
    expect(dropPlan(rows, 2, 5, 24, 7, 10)).toEqual({ kind: 'newLayer', start: 7 });
    expect(dropPlan(rows, 9, 5, 24, -3, 10)).toEqual({ kind: 'newLayer', start: 0 });
  });
});

describe('clip lanes: marks and time', () => {
  it('marks speed, reverse, loop, mode', () => {
    expect(clipMarks(createClip('x', 0, 10))).toEqual([]);
    expect(clipMarks(createClip('x', 0, 10, { speed: -2, loop: 'pingpong', mode: 'render' }))).toEqual(['200%', 'rev', 'ping-pong', 'rendered']);
    expect(clipMarks(createClip('x', 0, 10, { speed: 0.5, reverse: true }))).toEqual(['50%', 'rev']);
    expect(clipMarks(createClip('x', 0, 10, { remap: true }))).toEqual(['remap']);
    expect(clipMarks(createClip('x', 0, 10, { freeze: true }))).toEqual(['freeze']);
  });
  it('maps an inner frame back to the parent frame (linear clips)', () => {
    const c = createClip('x', 100, 20, { srcIn: 5, speed: 2 });
    expect(parentFrameFor(c, 5)).toBe(100);
    expect(parentFrameFor(c, 15)).toBe(105);
    expect(parentFrameFor(c, 100)).toBeUndefined();
    const r = createClip('x', 100, 10, { srcIn: 0, speed: 1, reverse: true });
    expect(parentFrameFor(r, 9)).toBe(100);
    expect(parentFrameFor(r, 0)).toBe(109);
    expect(parentFrameFor(createClip('x', 0, 10, { freeze: true }), 3)).toBeUndefined();
  });
});
