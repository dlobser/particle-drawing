import { describe, expect, it } from 'vitest';
import { mat4 } from 'gl-matrix';
import { createDocument, newId, DocStore, addStroke, setProperty, type Stroke, type Track } from '../core';
import { pathFromPolyline } from '../curves/bezier';
import {
  canvasRay, computeViewProjection, identityView, intersectSurfacePlane, rotateViewAt, worldToCanvas, zoomViewAt, type FrameSize,
} from './camera';
import { defaultCamera, frameView } from './frameCamera';
import { evaluateScene } from './evaluate';
import { bakeStroke } from './bake/bakeStroke';
import { BakeCache } from './bake/cache';
import { SampleArena } from './bake/arena';
import { LiveStrokeBuilder } from './bake/live';
import { SAMPLE_FLOATS, S_POS, S_SIDE, S_WIDTH, S_ARC, S_COLOR } from './bake/layout';
import { registerModifier, modifiers } from './modifiers';
import { planDots } from './styles/particlePlan';
import { pickStrokeAt } from './pick';
import { renderStyles } from './styles';

const size: FrameSize = { frameW: 1920, frameH: 1080, canvasW: 1000, canvasH: 800 };

function strokeFrom(points: [number, number, number][], width = 10): Stroke {
  const path = pathFromPolyline(points);
  return {
    id: newId('k'), kind: 'ink', surface: '', look: '', color: [1, 0, 0, 1], seed: 5,
    curve: { type: 'bezier', closed: false, count: points.length, points: path.points },
    channels: { width: { keys: [[0, width], [1, width]] } },
  };
}

describe('camera and view', () => {
  it('maps the project frame corners to the fitted canvas rectangle', () => {
    const cam = defaultCamera(1080);
    const vp = computeViewProjection(cam, identityView(), size);
    const c = worldToCanvas([960, 540, 0], vp, size)!;
    const fit = Math.min(1000 / 1920, 800 / 1080) * 0.92;
    expect(c[0]).toBeCloseTo(500 + 960 * fit, 3);
    expect(c[1]).toBeCloseTo(400 - 540 * fit, 3);
    // pxScale: 1 unit at the home plane = fit canvas px
    expect(vp.pxScale / c[2]).toBeCloseTo(fit, 6);
  });

  it('casts a ray through a pixel back onto the home plane', () => {
    const cam = defaultCamera(1080);
    const view = { panX: 40, panY: -25, zoom: 2.5, rotation: 0.7, flip: true };
    const vp = computeViewProjection(cam, view, size);
    const target: [number, number, number] = [123, -321, 0];
    const px = worldToCanvas(target, vp, size)!;
    const hit = intersectSurfacePlane(canvasRay(px[0], px[1], vp, size), mat4.create())!;
    expect(hit[0]).toBeCloseTo(123, 2);
    expect(hit[1]).toBeCloseTo(-321, 2);
  });

  it('view zoom and rotate keep the pivot pixel fixed and never move the camera', () => {
    const cam = defaultCamera(1080);
    const before = mat4.clone(cam.world);
    let view = identityView();
    const vp0 = computeViewProjection(cam, view, size);
    const pivot = [700, 300] as const;
    const hit0 = intersectSurfacePlane(canvasRay(pivot[0], pivot[1], vp0, size), mat4.create())!;
    view = zoomViewAt(view, 3, pivot[0], pivot[1], size);
    view = rotateViewAt(view, 0.4, pivot[0], pivot[1], size);
    const vp1 = computeViewProjection(cam, view, size);
    const hit1 = intersectSurfacePlane(canvasRay(pivot[0], pivot[1], vp1, size), mat4.create())!;
    expect(hit1[0]).toBeCloseTo(hit0[0], 3);
    expect(hit1[1]).toBeCloseTo(hit0[1], 3);
    expect(mat4.equals(cam.world, before)).toBe(true);
  });

  it('the document camera frames the home plane at 1 unit = 1 frame px', () => {
    const doc = createDocument();
    const fv = frameView(evaluateScene(doc, 0), 1920 / 0.92, 1080 / 0.92);
    const a = worldToCanvas([0, 0, 0], fv.vp, fv.size)!;
    const b = worldToCanvas([100, 0, 0], fv.vp, fv.size)!;
    expect(b[0] - a[0]).toBeCloseTo(100, 3);
  });
});

describe('evaluate', () => {
  it('lists strokes of the drawing visible at a frame, in order', () => {
    const doc = createDocument({ frames: 10 });
    const store = new DocStore(doc);
    const layer = doc.layers[0];
    layer.drawings[0].length = 5;
    layer.drawings.push({ id: 'd2', start: 5, length: 5, strokes: [] });
    const a = strokeFrom([[0, 0, 0], [10, 0, 0]]), b = strokeFrom([[0, 5, 0], [10, 5, 0]]);
    store.execute(addStroke(a, layer.id, layer.drawings[0].id));
    store.execute(addStroke(b, layer.id, 'd2'));
    expect(evaluateScene(doc, 2).strokes.map((s) => s.stroke.id)).toEqual([a.id]);
    expect(evaluateScene(doc, 7).strokes.map((s) => s.stroke.id)).toEqual([b.id]);
    store.execute(setProperty(layer.id, 'visible', false));
    expect(evaluateScene(doc, 2).strokes).toHaveLength(0);
  });

  it('applies tracks to copies without touching the document', () => {
    const doc = createDocument();
    const look = doc.looks[0];
    const track: Track = { id: 'tr1', target: look.id, path: 'styles.0.density', keys: [{ t: 0, v: 0, out: 'linear' }, { t: 10, v: 2, in: 'linear' }] };
    doc.tracks.push(track);
    const scene = evaluateScene(doc, 5);
    expect(scene.looks.get(look.id)!.styles[0].density).toBeCloseTo(1);
    expect(look.styles[0].density).toBe(0.6);
    expect(scene.animatedIds.has(look.id)).toBe(true);
  });

  it('computes world matrices through the hierarchy', () => {
    const doc = createDocument();
    const surface = doc.nodes.find((n) => n.type === 'surface')!;
    doc.nodes.push({ id: 'g1', type: 'group', name: 'G', parent: null, transform: { t: [100, 0, 0], r: [0, 0, 0], s: [1, 1, 1], order: 'XYZ' } });
    surface.parent = 'g1';
    surface.transform.t = [0, 50, 0];
    const m = evaluateScene(doc, 0).worldMatrices.get(surface.id)!;
    expect([m[12], m[13], m[14]]).toEqual([100, 50, 0]);
  });
});

describe('bake', () => {
  it('bakes evenly spaced samples with frames and channels', () => {
    const s = strokeFrom([[0, 0, 0], [100, 0, 0]], 12);
    const b = bakeStroke(s);
    expect(b.length).toBeCloseTo(100, 3);
    expect(b.count).toBe(51);
    for (let i = 0; i < b.count; i++) {
      const o = i * SAMPLE_FLOATS;
      expect(b.data[o + S_POS]).toBeCloseTo((100 * i) / (b.count - 1), 3);
      expect(b.data[o + S_WIDTH]).toBeCloseTo(12);
      // side is to the right of travel (travel +x, view from +z): -y
      expect(b.data[o + S_SIDE + 1]).toBeCloseTo(-1);
      expect(b.data[o + S_ARC]).toBeCloseTo(b.data[o + S_POS], 3);
    }
    expect(b.meanWidth).toBeCloseTo(12);
    expect([...b.data.slice(S_COLOR, S_COLOR + 4)]).toEqual([1, 0, 0, 1]);
  });

  it('frames do not flip around a curve', () => {
    const pts: [number, number, number][] = Array.from({ length: 40 }, (_, i) => [Math.cos(i * 0.15) * 50, Math.sin(i * 0.15) * 50, 0]);
    const b = bakeStroke(strokeFrom(pts));
    for (let i = 0; i < b.count; i++) {
      const o = i * SAMPLE_FLOATS;
      // counter-clockwise circle: right of travel points outward
      const px = b.data[o], py = b.data[o + 1];
      const dot = (b.data[o + S_SIDE] * px + b.data[o + S_SIDE + 1] * py) / Math.hypot(px, py);
      expect(dot).toBeGreaterThan(0.95);
    }
  });

  it('clamps sample counts between 8 and 1024', () => {
    expect(bakeStroke(strokeFrom([[0, 0, 0], [1, 0, 0]])).count).toBe(8);
    expect(bakeStroke(strokeFrom([[0, 0, 0], [100000, 0, 0]])).count).toBe(1024);
  });
});

describe('bake cache and modifiers', () => {
  it('re-bakes only invalidated strokes', () => {
    const doc = createDocument();
    const layer = doc.layers[0];
    const a = strokeFrom([[0, 0, 0], [50, 0, 0]]), b = strokeFrom([[0, 9, 0], [50, 9, 0]]);
    doc.strokes.push(a, b);
    layer.drawings[0].strokes.push(a.id, b.id);
    const cache = new BakeCache(new SampleArena(64));
    const scene = evaluateScene(doc, 0);
    const ctx = { doc, scene, time: 0, frame: 0 };
    scene.strokes.forEach((s) => cache.get(s, ctx));
    expect(cache.bakesThisFrame).toBe(2);
    cache.bakesThisFrame = 0;
    scene.strokes.forEach((s) => cache.get(s, ctx));
    expect(cache.bakesThisFrame).toBe(0);
    cache.invalidate([a.id]);
    scene.strokes.forEach((s) => cache.get(s, ctx));
    expect(cache.bakesThisFrame).toBe(1);
    cache.retain(new Set([b.id]));
    expect(cache.size).toBe(1);
  });

  it('runs registered modifiers: displacement, copies and time dependence', () => {
    const doc = createDocument();
    const a = strokeFrom([[0, 0, 0], [50, 0, 0]]);
    a.testLift = 7;
    doc.strokes.push(a);
    doc.layers[0].drawings[0].strokes.push(a.id);
    registerModifier({
      id: 'test-lift',
      label: 'Test lift',
      appliesTo: (s) => typeof s.testLift === 'number',
      timeDependent: true,
      displace(baked, s, ctx) {
        for (let i = 0; i < baked.count; i++) baked.data[i * SAMPLE_FLOATS + 2] += (s.testLift as number) + ctx.frame;
      },
      copies: () => [mat4.fromTranslation(mat4.create(), [0, 100, 0]) as Float32Array],
    });
    try {
      const cache = new BakeCache();
      const s0 = evaluateScene(doc, 0);
      const e0 = cache.get(s0.strokes[0], { doc, scene: s0, time: 0, frame: 0 });
      expect(e0.baked.data[2]).toBe(7);
      expect(e0.baked.copies).toHaveLength(1);
      const s3 = evaluateScene(doc, 3);
      const e3 = cache.get(s3.strokes[0], { doc, scene: s3, time: 3, frame: 3 });
      expect(e3.baked.data[2]).toBe(10);
    } finally {
      // keep the registry clean for other tests
      (modifiers as unknown as { register: (m: unknown) => void }).register({ id: 'test-lift', label: 'off', appliesTo: () => false });
    }
  });
});

describe('arena', () => {
  it('reuses freed ranges and grows', () => {
    const a = new SampleArena(16);
    const x = a.alloc(10);
    a.release(x, 10);
    expect(a.alloc(4)).toBe(x);
    a.alloc(100);
    expect(a.capacity).toBeGreaterThanOrEqual(110);
    a.write(0, new Float32Array(SAMPLE_FLOATS * 2));
    expect(a.takeDirty()).toEqual({ from: 0, to: 2 });
    expect(a.takeDirty()).toBeNull();
  });
});

describe('live stroke builder', () => {
  it('appends evenly spaced samples and only reports the changed tail', () => {
    const b = new LiveStrokeBuilder([0, 0, 0, 1], 2);
    expect(b.push([0, 0, 0], { width: 5 })).toBe(0);
    b.push([10, 0, 0], { width: 5 });
    expect(b.count).toBe(6);
    const from = b.push([20, 0, 0], { width: 5 });
    expect(from).toBeGreaterThanOrEqual(4);
    expect(b.count).toBe(11);
    expect(b.length).toBeCloseTo(20);
    for (let i = 0; i < b.count; i++) expect(b.data[i * SAMPLE_FLOATS]).toBeCloseTo(i * 2, 4);
    expect(b.data[5 * SAMPLE_FLOATS + S_SIDE + 1]).toBeCloseTo(-1);
  });

  it('has no provisional tip between spacing steps (append-only, see bake/live.test.ts)', () => {
    const b = new LiveStrokeBuilder([0, 0, 0, 1], 2);
    b.push([0, 0, 0], {});
    b.push([3, 0, 0], {});
    expect(b.count).toBe(2);
    expect(b.data[1 * SAMPLE_FLOATS]).toBeCloseTo(2);
  });
});

describe('particle plan', () => {
  const style = { type: 'particles', density: 0.5, maxDots: 1000000 };
  const item = { strokeId: 'k', seed: 1, layerIndex: 0, sampleOffset: 0, sampleCount: 10, length: 200, meanWidth: 10, meanDensity: 1, style, lookId: 'l', model: mat4.create() };
  it('N = density x length x width x density channel', () => {
    const p = planDots(item, style);
    expect(p.count).toBe(1000);
    expect(p.spacing).toBeCloseTo(0.2);
  });
  it('caps by maxDots and makes a dab for taps', () => {
    expect(planDots(item, { ...style, maxDots: 10 }).count).toBe(10);
    const dab = planDots({ ...item, length: 0 }, style);
    expect(dab.spacing).toBe(0);
    expect(dab.count).toBe(Math.round(0.5 * Math.PI / 4 * 100));
  });
  it('live strokes use a fixed spacing so dots do not move as the stroke grows', () => {
    const live = { ...item, liveDotSpacing: 0.25 };
    expect(planDots(live, style).spacing).toBe(0.25);
    expect(planDots({ ...live, length: 400 }, style).count).toBe(1601);
  });
});

describe('picking', () => {
  it('finds the topmost stroke near a pixel', () => {
    const cam = defaultCamera(1080);
    const vp = computeViewProjection(cam, identityView(), size);
    const a = bakeStroke(strokeFrom([[-100, 0, 0], [100, 0, 0]]));
    const b = bakeStroke(strokeFrom([[0, -100, 0], [0, 100, 0]]));
    const cands = [
      { id: 'a', data: a.data, count: a.count, model: mat4.create() },
      { id: 'b', data: b.data, count: b.count, model: mat4.create() },
    ];
    const centre = worldToCanvas([0, 0, 0], vp, size)!;
    expect(pickStrokeAt(cands, vp, size, centre[0], centre[1])).toBe('b');
    const onA = worldToCanvas([80, 0, 0], vp, size)!;
    expect(pickStrokeAt(cands, vp, size, onA[0], onA[1])).toBe('a');
    expect(pickStrokeAt(cands, vp, size, 5, 5)).toBeNull();
  });
  it('picks a render clip card only where no stroke is (strokes under the card stay pickable)', () => {
    const cam = defaultCamera(1080);
    const vp = computeViewProjection(cam, identityView(), size);
    const a = bakeStroke(strokeFrom([[-100, 0, 0], [100, 0, 0]]));
    // two triangles covering the frame (like engine CARD_SAMPLES x the card matrix), drawn above the stroke
    const card = new Float32Array(6 * SAMPLE_FLOATS);
    const corners = [[-960, -540], [960, -540], [960, 540], [-960, -540], [960, 540], [-960, 540]];
    corners.forEach(([x, y], i) => card.set([x, y, 0], i * SAMPLE_FLOATS + S_POS));
    const clip = { clipId: 'clip1', layerId: 'L', compId: 'C' };
    const cands = [
      { id: 'a', data: a.data, count: a.count, model: mat4.create() },
      { id: 'clip1', data: card, count: 6, model: mat4.create(), area: true, clip },
    ];
    const onA = worldToCanvas([80, 0, 0], vp, size)!;
    expect(pickStrokeAt(cands, vp, size, onA[0], onA[1])).toBe('a');
    const empty = worldToCanvas([0, 300, 0], vp, size)!;
    expect(pickStrokeAt(cands, vp, size, empty[0], empty[1])).toBe('clip1');
    // a scene clip's stroke (strokeId set) is an ordinary candidate
    const fillLike = { ...cands[1], clip: { ...clip, strokeId: 'x~cclip1' } };
    expect(pickStrokeAt([cands[0], fillLike], vp, size, onA[0], onA[1])).toBe('clip1');
  });
});

describe('registries', () => {
  it('discovers the built-in render styles', () => {
    expect(renderStyles.all().map((s) => s.id)).toEqual(['line', 'particles', 'ribbon', 'fill']);
  });
});
