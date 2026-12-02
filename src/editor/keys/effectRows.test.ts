import { describe, expect, it } from 'vitest';
import { createDocument, createNode, type Stroke } from '../../core';
import { buildRows } from './model';

describe('dope sheet: effects reaching a stroke', () => {
  it('adds a closed summary row under a stroke that opens to one row per effect with its keys', () => {
    const doc = createDocument();
    const s = { id: 's1', kind: 'ink', surface: 'x', look: 'l', color: [0, 0, 0, 1], seed: 1, curve: { type: 'bezier', closed: false, count: 0, points: [] }, channels: {} } as unknown as Stroke;
    doc.strokes.push(s);
    const f = createNode('force', { name: 'Noise', kind: 'noise' });
    doc.nodes.push(f);
    doc.tracks.push({ id: 't', target: f.id, path: 'strength', keys: [{ t: 0, v: 1 }, { t: 10, v: 2 }] });
    const effectsFor = () => [{ id: f.id, label: 'Noise · Scene' }];
    const closed = buildRows(doc, { objects: ['s1'], collapsed: new Set(), filter: '', effectsFor });
    const head = closed.find((r) => r.kind === 'effects')!;
    expect(head.label).toContain('(1)');
    expect(head.tracks).toHaveLength(1);
    expect(closed.some((r) => r.kind === 'effect')).toBe(false);
    const open = buildRows(doc, { objects: ['s1'], collapsed: new Set([head.id]), filter: '', effectsFor });
    const row = open.find((r) => r.kind === 'effect')!;
    expect(row.target).toBe(f.id);
    expect(row.tracks[0].id).toBe('t');
    // the force's own keys are listed when the force itself is shown
    expect(buildRows(doc, { objects: [f.id], collapsed: new Set(), filter: '' }).some((r) => r.track?.id === 't')).toBe(true);
  });
});
