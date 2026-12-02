/** Force active range / fades through prepareForces (core/effects/activity.ts). */
import { describe, expect, it } from 'vitest';
import { createDocument, createNode } from '../../core';
import { evaluateScene } from '../evaluate';
import { prepareForces } from './prepare';
import { R_STRENGTH } from './record';
import '../modifiers';

describe('force activity at evaluation', () => {
  it('range 40..120 with 10-frame fades scales the packed strength; defaults leave it alone', () => {
    const doc = createDocument({ frames: 240 });
    const trimmed = createNode('force', { kind: 'noise', strength: 20, shape: 'infinite', activeStart: 40, activeEnd: 120, fadeIn: 10, fadeOut: 10 });
    const always = createNode('force', { kind: 'noise', strength: 20, shape: 'infinite' });
    doc.nodes.push(trimmed, always);
    const at = (t: number, id: string) => prepareForces(doc, evaluateScene(doc, t)).forces.find((f) => f.id === id)?.rec[R_STRENGTH] ?? 0;
    expect(at(30, trimmed.id)).toBe(0);
    expect(at(45, trimmed.id)).toBeCloseTo(10);
    expect(at(80, trimmed.id)).toBeCloseTo(20);
    expect(at(115, trimmed.id)).toBeCloseTo(10);
    expect(at(130, trimmed.id)).toBe(0);
    for (const t of [0, 130, 239]) expect(at(t, always.id)).toBeCloseTo(20);
    doc.settings.frames = 480; // whole-project range follows the project length
    expect(at(400, always.id)).toBeCloseTo(20);
  });

  it('a keyed enabled is stepped and switches the force off (keys store 1 / 0)', () => {
    const doc = createDocument({ frames: 240 });
    const f = createNode('force', { kind: 'noise', strength: 20, shape: 'infinite' });
    doc.nodes.push(f);
    doc.tracks.push({ id: 'tk', target: f.id, path: 'enabled', keys: [{ t: 0, v: 1 }, { t: 50, v: 0 }, { t: 100, v: 1 }] });
    const on = (t: number) => prepareForces(doc, evaluateScene(doc, t)).forces.some((x) => x.id === f.id);
    expect(on(10)).toBe(true);
    expect(on(49)).toBe(true); // stepped: no half-way value before the key
    expect(on(50)).toBe(false);
    expect(on(99)).toBe(false);
    expect(on(100)).toBe(true);
    expect(evaluateScene(doc, 60).nodes.get(f.id)?.enabled).toBe(false);
  });
});
