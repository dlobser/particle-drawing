/**
 * Bake smear -> shape keys: each target gets a shape key holding its smeared shape (head = 1) and
 * colour; the key's blend follows the smear's head (its keys copied, else 1). The smear stroke is
 * removed. One undo step; undo restores the live smear.
 */
import { mat4 } from 'gl-matrix';
import { clone, mutate, newId, type Id, type PDDocument, type Stroke, type Track } from '../../core';
import { bakeStroke } from '../../engine/bake/bakeStroke';
import { SAMPLE_FLOATS, S_COLOR, S_POS } from '../../engine/bake/layout';
import { evaluateScene } from '../../engine/evaluate';
import { smearBaked } from '../../engine/modifiers/smear.mod';
import type { ShapeKey } from '../../engine/modifiers/smearShapeKey.mod';
import { smearParams, smearPathWorld, type SceneSmear } from '../../engine/smear/scene';
import { readList } from '../../engine/reveal/params';

const round = (v: number) => Math.round(v * 1e4) / 1e4;

export function bakeSmears(doc: PDDocument, smearIds: Id[], frame: number) {
  const scene = evaluateScene(doc, frame);
  const esById = new Map(scene.strokes.map((es) => [es.stroke.id, es]));
  const changes: { target: Stroke; key: ShapeKey; track?: Track }[] = [];
  const removed: Stroke[] = [];
  for (const sid of smearIds) {
    const es = esById.get(sid);
    const smear = doc.strokes.find((s) => s.id === sid);
    if (!smear || smear.kind !== 'smear') continue;
    const model = (es?.model ?? mat4.create()) as unknown as ArrayLike<number>;
    const sm: SceneSmear = {
      es: es!, index: 0, path: smearPathWorld(smear, model), params: { ...smearParams(smear), head: 1 },
      affects: 'both', tint: Number((smear.smear as { tint?: number } | undefined)?.tint ?? 1), sig: '',
    };
    const headTrack = doc.tracks.find((t) => t.target === sid && t.path === 'reveal.head');
    for (const tid of readList((smear.smear as Record<string, unknown> | undefined)?.targets)) {
      const target = doc.strokes.find((s) => s.id === tid);
      const tes = esById.get(tid);
      if (!target) continue;
      const b = bakeStroke(target);
      const before = b.data.slice();
      smearBaked(b.data, b.count, (tes?.model ?? mat4.create()) as unknown as ArrayLike<number>, [sm]);
      const positions: number[] = [], colors: number[] = [];
      let moved = false;
      for (let i = 0; i < b.count; i++) {
        const o = i * SAMPLE_FLOATS;
        for (let c = 0; c < 3; c++) {
          positions.push(round(b.data[o + S_POS + c]));
          colors.push(round(b.data[o + S_COLOR + c]));
          if (Math.abs(b.data[o + S_POS + c] - before[o + S_POS + c]) > 1e-4 || Math.abs(b.data[o + S_COLOR + c] - before[o + S_COLOR + c]) > 1e-4) moved = true;
        }
      }
      if (!moved) continue;
      const index = (Array.isArray(target.shapeKeys) ? (target.shapeKeys as unknown[]).length : 0) + changes.filter((c) => c.target === target).length;
      const key: ShapeKey = { id: newId('sk'), name: `Smear ${sid}`, positions, colors, blend: headTrack ? 0 : 1 };
      const track: Track | undefined = headTrack
        ? { ...clone(headTrack), id: newId('tr'), target: tid, path: `shapeKeys.${index}.blend`, keys: headTrack.keys.map((k) => ({ ...k, id: undefined, v: Math.max(0, Math.min(1, Number(k.v))) })) }
        : undefined;
      changes.push({ target, key, track });
    }
    removed.push(smear);
  }
  return { changes, removed };
}

/** Command: add the shape keys / blend tracks, remove the smears (and their tracks) from strokes and drawings. */
export function bakeSmearCommand(doc: PDDocument, smearIds: Id[], frame: number) {
  const { changes, removed } = bakeSmears(doc, smearIds, frame);
  const ids = [...new Set([...changes.map((c) => c.target.id), ...removed.map((s) => s.id)])];
  let snapshot: { strokes: Stroke[]; tracks: Track[]; drawings: [Id, Id[]][]; keys: [Stroke, unknown][] } | null = null;
  return mutate('Bake smear', { ids, structural: true }, (d) => {
    snapshot = {
      strokes: d.strokes.slice(), tracks: d.tracks.slice(),
      drawings: d.layers.flatMap((l) => l.drawings.map((dr) => [dr.id, dr.strokes.slice()] as [Id, Id[]])),
      keys: changes.map((c) => [c.target, c.target.shapeKeys]),
    };
    for (const c of changes) {
      const list = Array.isArray(c.target.shapeKeys) ? (c.target.shapeKeys as ShapeKey[]).slice() : [];
      list.push(c.key);
      c.target.shapeKeys = list;
      if (c.track) d.tracks.push(c.track);
    }
    const gone = new Set(removed.map((s) => s.id));
    const keepS = d.strokes.filter((s) => !gone.has(s.id));
    d.strokes.splice(0, d.strokes.length, ...keepS);
    const keepT = d.tracks.filter((t) => !gone.has(t.target));
    d.tracks.splice(0, d.tracks.length, ...keepT);
    for (const l of d.layers) for (const dr of l.drawings) dr.strokes = dr.strokes.filter((id) => !gone.has(id));
  }, (d) => {
    if (!snapshot) return;
    d.strokes.splice(0, d.strokes.length, ...snapshot.strokes);
    d.tracks.splice(0, d.tracks.length, ...snapshot.tracks);
    const map = new Map(snapshot.drawings);
    for (const l of d.layers) for (const dr of l.drawings) if (map.has(dr.id)) dr.strokes = map.get(dr.id)!;
    for (const [s, k] of snapshot.keys) {
      if (k === undefined) delete s.shapeKeys;
      else s.shapeKeys = k;
    }
  });
}
