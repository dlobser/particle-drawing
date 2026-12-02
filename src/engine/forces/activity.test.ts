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
});
