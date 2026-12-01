/**
 * Force / echo / field commands (each one undo step). Forces are `force` nodes; scope follows where
 * they are attached (engine/forces/prepare.ts): parent under a group or surface, `attach.layer`,
 * `attach.stroke`, or the scene root (global).
 */
import { mat4 } from 'gl-matrix';
import {
  addItem, clone, createNode, identityTransform, mutate, newId, newSeed, setProperty,
  type Command, type Id, type Look, type PDDocument, type SceneNode, type Stroke, type Track,
} from '../../core';
import { fitBezierPath } from '../../curves/fit';
import { bakeEchoCopies } from '../../engine/forces/echoBake';
import { carrierBaked } from '../../engine/forces/follow';
import { SAMPLE_FLOATS } from '../../engine/bake/layout';
import {
  combFromPolylines, createVectorField, decodeFieldImage, encodeFloats, fieldGrid, listFields, localToGrid,
  type FieldImportOptions, type VectorField,
} from '../../engine/forces/field';
import { KIND_LABEL, type ForceKind } from '../../engine/forces/record';
import { transformPoint } from '../../engine/scene/xform';
import { useEditor } from '../state/editorStore';
import { activeSurfaceId, docStore, requestRender } from '../state/session';
import { currentScene } from '../viewport3d/sceneCache';

/** Sensible starting values per kind (everything else = registered defaults). */
export const KIND_DEFAULTS: Partial<Record<ForceKind, Record<string, unknown>>> = {
  gravity: { strength: 40, radius: 400, falloff: 'smooth', timing: 'afterDrawn' },
  field: { strength: 60, shape: 'infinite', timing: 'afterDrawn', target: 'strokes' },
  swirl: { strength: 60, radius: 400, falloff: 'smooth', twist: 0.5 },
  noise: { strength: 25, shape: 'infinite', frequency: 0.008, speed: 0.3, octaves: 2 },
  wave: { strength: 12, radius: 800, falloff: 'linear', wavelength: 120, speed: 0, timing: 'origin' },
  cymatics: { strength: 40, shape: 'infinite', modeN: 3, modeM: 5, plateSize: 1000, timing: 'origin', target: 'particles' },
  tornado: { strength: 90, shape: 'cylinder', radius: 250, height: 600, twist: 1 },
  torus: { strength: 60, radius: 600, ringRadius: 250 },
  shell: { strength: 60, radius: 700, shellRadius: 300 },
  lineAttract: { strength: 40, radius: 400, segLength: 500 },
  twistString: { strength: 40, shape: 'cylinder', radius: 300, ringRadius: 60, angularSpeed: 90 },
  burst: { strength: 120, radius: 500, falloff: 'smooth', timing: 'origin', rate: 6 },
  cone: { strength: 60, radius: 600, coneAngle: 30 },
  recall: { strength: 0, shape: 'infinite', timing: 'origin' },
  freeze: { strength: 1, radius: 300, timing: 'origin' },
  wind: { strength: 40, shape: 'infinite', gust: 0.6, gustFreq: 0.5 },
  drift: { strength: 20, shape: 'infinite', frequency: 0.006, speed: 0.15, focusRadius: 200 },
  followPath: { strength: 80, shape: 'infinite', target: 'strokes' },
  attractShape: { strength: 0.5, shape: 'infinite', target: 'strokes', timing: 'origin' },
  bend: { strength: 45, radius: 400, shape: 'infinite', target: 'strokes', timing: 'origin' },
  twist: { strength: 90, radius: 400, shape: 'infinite', timing: 'origin' },
  taper: { strength: 0.5, radius: 400, shape: 'infinite', timing: 'origin' },
};

/** World matrix of a node id or the inverse-ready model of an attach owner. */
function ownerWorld(parent: Id | null, attachStroke?: Id): mat4 {
  const scene = currentScene();
  if (attachStroke) return (scene.strokes.find((s) => s.stroke.id === attachStroke)?.model as mat4) ?? mat4.create();
  return parent ? ((scene.worldMatrices.get(parent) as mat4) ?? mat4.create()) : mat4.create();
}

/**
 * Add a force. `owner` decides its reach: a group/surface node id (parented), { layer } or { stroke }
 * (attach), or nothing (global). `world` is the world position for the force centre.
 */
export function addForceCommand(kind: ForceKind, world: [number, number, number], owner?: { node?: Id; layer?: Id; stroke?: Id }): { cmd: Command; node: SceneNode } {
  const parent = owner?.node ?? null;
  const inv = mat4.invert(mat4.create(), ownerWorld(parent, owner?.stroke)) ?? mat4.create();
  const t = transformPoint(inv, world);
  const node = createNode('force', {
    name: KIND_LABEL[kind], parent,
    transform: { ...identityTransform(), t: [t[0], t[1], t[2]] },
    kind, enabled: true, target: 'both', timing: 'afterDrawn', strength: 12, radius: 600,
    ...(KIND_DEFAULTS[kind] ?? {}),
  });
  if (owner?.layer) node.attach = { layer: owner.layer };
  if (owner?.stroke) node.attach = { stroke: owner.stroke };
  if (kind === 'cymatics') {
    // plate covers the project frame by default
    node.plateSize = Math.max(docStore.doc.settings.width, docStore.doc.settings.height);
  }
  return { cmd: addItem('nodes', node, undefined, `Add ${KIND_LABEL[kind]}`), node };
}

export function addForce(kind: ForceKind, world?: [number, number, number]): Id {
  const sel = useEditor.getState().selection;
  const d = docStore.doc;
  // attach to the selected group/surface (local force), else global
  const owner = sel.map((id) => d.nodes.find((n) => n.id === id)).find((n) => n && (n.type === 'group' || n.type === 'surface'));
  const pos = world ?? (activeSurfaceId() ? transformPoint(ownerWorld(activeSurfaceId()!), [0, 0, 0]) : [0, 0, 0]);
  const { cmd, node } = addForceCommand(kind, pos as [number, number, number], owner ? { node: owner.id } : undefined);
  docStore.execute(cmd);
  useEditor.getState().setSelection([node.id]);
  requestRender();
  return node.id;
}

export const forceNodes = (doc: PDDocument = docStore.doc) => doc.nodes.filter((n) => n.type === 'force');

/** Change a force's reach (keeps its world position). */
export function setForceScope(forceId: Id, scope: { kind: 'global' } | { kind: 'node' | 'layer' | 'stroke'; id: Id }) {
  const n = docStore.doc.nodes.find((x) => x.id === forceId);
  if (!n) return;
  const scene = currentScene();
  const world = (scene.worldMatrices.get(forceId) as mat4) ?? mat4.create();
  const pos = transformPoint(world, [0, 0, 0]);
  const parent = scope.kind === 'node' ? scope.id : null;
  const attach = scope.kind === 'layer' ? { layer: scope.id } : scope.kind === 'stroke' ? { stroke: scope.id } : undefined;
  const inv = mat4.invert(mat4.create(), ownerWorld(parent, scope.kind === 'stroke' ? scope.id : undefined)) ?? mat4.create();
  const t = transformPoint(inv, pos);
  const prev = { parent: n.parent, attach: n.attach, t: [...n.transform.t] };
  docStore.execute(mutate('Change force reach', { ids: [forceId] }, () => {
    n.parent = parent;
    if (attach) n.attach = attach;
    else delete n.attach;
    n.transform.t = [t[0], t[1], t[2]];
  }, () => {
    n.parent = prev.parent;
    if (prev.attach) n.attach = prev.attach;
    else delete n.attach;
    n.transform.t = prev.t as [number, number, number];
  }));
}

// ---- follow / bind
export function bindForceTo(forceId: Id, carrier: Id | '') {
  const n = docStore.doc.nodes.find((x) => x.id === forceId);
  if (!n) return;
  const follow = { ...((n.follow as object | undefined) ?? {}), stroke: carrier };
  docStore.execute(setProperty(forceId, 'follow', follow, carrier === 'brush' ? 'Bind force to brush' : carrier ? 'Bind force to line' : 'Unbind force'));
  requestRender();
}

/** Brush-bound forces (presets copied onto each new stroke). */
export const brushForces = () => forceNodes().filter((n) => (n.follow as { stroke?: string } | undefined)?.stroke === 'brush' && n.enabled !== false);

/**
 * Called by the brush hook at pen-up, inside the "Draw stroke" gesture, right before the stroke is
 * added (the stroke object may still be changed): give the stroke a draw-on at the recorded pace
 * (head keys from the pen timing) and its own instance of every brush-bound force riding its head.
 */
export function instanceBrushForces(stroke: Stroke, timing: { x: number; y: number; z: number; t: number }[]) {
  const presets = brushForces();
  if (!presets.length) return;
  const fps = docStore.doc.settings.fps || 24;
  const f0 = useEditor.getState().frame;
  const raw = { count: timing.length, data: timing.flatMap((s) => [s.x, s.y, s.z, 0, 0, 0, 0, s.t - timing[0].t]) };
  const keys = headKeysFromRaw({ ...stroke, raw: { layout: '', ...raw } }, f0, fps);
  if (keys && stroke.reveal === undefined) {
    stroke.reveal = { mode: 'whole', head: 1 };
    const track: Track = { id: newId('t'), target: stroke.id, path: 'reveal.head', keys };
    docStore.execute(mutate('Draw-on at the recorded pace', { ids: [stroke.id] }, (d) => void d.tracks.push(track), (d) => {
      const i = d.tracks.indexOf(track);
      if (i >= 0) d.tracks.splice(i, 1);
    }));
  }
  for (const p of presets) {
    const inst = clone(p) as SceneNode;
    inst.id = newId('n');
    inst.name = `${p.name} · ${stroke.id.slice(-4)}`;
    inst.follow = { ...((p.follow as object) ?? {}), stroke: stroke.id };
    inst.brushPreset = p.id;
    docStore.execute(addItem('nodes', inst, undefined, 'Force on stroke'));
  }
}

/** Head keys (linear, about one per frame) from the raw recording's timing. */
export function headKeysFromRaw(stroke: Stroke, f0: number, fps: number): Track['keys'] | null {
  const raw = stroke.raw;
  if (!raw || raw.count < 2) return null;
  const stride = raw.data.length / raw.count;
  const cum: number[] = [0];
  for (let i = 1; i < raw.count; i++) {
    const a = (i - 1) * stride, b = i * stride;
    cum.push(cum[i - 1] + Math.hypot(raw.data[b] - raw.data[a], raw.data[b + 1] - raw.data[a + 1], raw.data[b + 2] - raw.data[a + 2]));
  }
  const total = cum[cum.length - 1] || 1;
  const keys: Track['keys'] = [];
  let lastF = -Infinity;
  for (let i = 0; i < raw.count; i++) {
    const f = f0 + (raw.data[i * stride + 7] / 1000) * fps;
    if (f - lastF < 1 && i !== raw.count - 1) continue;
    keys.push({ t: Math.round(f * 100) / 100, v: cum[i] / total, in: 'linear', out: 'linear' } as Track['keys'][number]);
    lastF = f;
  }
  if (keys.length < 2) keys.push({ t: keys[0].t + 1, v: 1, in: 'linear', out: 'linear' } as Track['keys'][number]);
  return keys;
}

/** A Look with no styles: strokes drawn with it render no ink (force-only gestures). */
export function forceOnlyLook(): Id {
  const d = docStore.doc;
  const hit = d.looks.find((l) => l.forceOnly === true);
  if (hit) return hit.id;
  const look: Look = { id: newId('lk'), name: 'No ink (force only)', styles: [], forceOnly: true };
  docStore.execute(addItem('looks', look, undefined, 'Force-only Look'));
  return look.id;
}

// ---- per-object switches
export function toggleEffectOff(targetId: Id, effectId: Id, off: boolean) {
  const d = docStore.doc;
  const obj = (d.strokes.find((s) => s.id === targetId) ?? d.nodes.find((n) => n.id === targetId) ?? d.layers.find((l) => l.id === targetId)) as Record<string, unknown> | undefined;
  if (!obj) return;
  const list = Array.isArray(obj.effectsOff) ? [...(obj.effectsOff as Id[])] : [];
  const next = off ? [...new Set([...list, effectId])] : list.filter((x) => x !== effectId);
  docStore.execute(setProperty(targetId, 'effectsOff', next, off ? 'Switch effect off here' : 'Switch effect on here'));
}

// ---- echo
export const ECHO_DEFAULT = () => ({ enabled: true, count: 8, timeOffset: 4, forceSteps: 1, revealOffset: 0, order: 'behind', seedPerCopy: true });

export function setEcho(targetId: Id, on: boolean) {
  docStore.execute(setProperty(targetId, 'echo', on ? ECHO_DEFAULT() : undefined, on ? 'Add echo' : 'Remove echo'));
  requestRender();
}

/** Bake the echo copies of strokes at the current frame into real strokes (echo then switched off). */
export function bakeEchoesToStrokes(strokeIds: Id[]) {
  const doc = docStore.doc;
  const frame = useEditor.getState().frame;
  docStore.beginGesture('Bake echoes to strokes');
  try {
    for (const id of strokeIds) {
      const src = doc.strokes.find((s) => s.id === id);
      if (!src) continue;
      const layer = doc.layers.find((l) => l.drawings.some((dr) => dr.strokes.includes(id)));
      const drawing = layer?.drawings.find((dr) => dr.strokes.includes(id));
      if (!layer || !drawing) continue;
      const copies = bakeEchoCopies(doc, id, frame);
      for (const c of copies) {
        if (c.points.length < 2) continue;
        const fit = fitBezierPath(c.points, { tolerance: 0.5 });
        const n = c.widths.length;
        const ch = (vals: number[]) => ({ keys: vals.map((v, i) => [n > 1 ? i / (n - 1) : 0, Math.round(v * 1000) / 1000] as [number, number]).filter((_, i) => i % Math.max(1, Math.floor(n / 32)) === 0 || i === n - 1) });
        const stroke: Stroke = {
          ...clone(src), id: newId('k'), seed: c.seed || newSeed(),
          curve: { type: 'bezier', closed: false, count: fit.path.points.length / 9, points: fit.path.points },
          channels: { ...clone(src.channels), width: ch(c.widths), opacity: ch(c.opacities) },
        };
        delete stroke.echo;
        delete stroke.raw;
        delete stroke.reveal;
        delete stroke.transform;
        docStore.execute(mutate('Baked echo copy', { ids: [stroke.id, layer.id], structural: true }, (d) => {
          d.strokes.push(stroke);
          const dr = d.layers.find((l) => l.id === layer.id)?.drawings.find((x) => x.id === drawing.id);
          dr?.strokes.splice(dr.strokes.indexOf(id), 0, stroke.id);
        }, (d) => {
          d.strokes.splice(d.strokes.findIndex((s) => s.id === stroke.id), 1);
          const dr = d.layers.find((l) => l.id === layer.id)?.drawings.find((x) => x.id === drawing.id);
          if (dr) dr.strokes.splice(dr.strokes.indexOf(stroke.id), 1);
        }));
      }
      if (src.echo) docStore.execute(setProperty(id, 'echo.enabled', false, 'Echo off'));
    }
  } finally {
    docStore.endGesture();
  }
  requestRender();
}

// ---- vector fields (doc.fields)
function fieldCommand(label: string, fieldId: Id, apply: (f: VectorField) => void, revert: (f: VectorField) => void): Command {
  const users = () => forceNodes().filter((n) => n.field === fieldId || n.fieldB === fieldId).map((n) => n.id);
  return mutate(label, { ids: users() }, (d) => {
    const f = listFields(d).find((x) => x.id === fieldId);
    if (f) apply(f);
  }, (d) => {
    const f = listFields(d).find((x) => x.id === fieldId);
    if (f) revert(f);
  });
}

export function newField(surfaceId: Id | undefined = activeSurfaceId()): Id | null {
  if (!surfaceId) return null;
  const d = docStore.doc;
  const f = createVectorField(newId('fld'), `Field ${listFields(d).length + 1}`, surfaceId, [d.settings.width, d.settings.height]);
  docStore.execute(mutate('New vector field', { ids: [], structural: false }, (doc) => {
    (doc.fields ??= []).push(f);
  }, (doc) => {
    doc.fields.splice(doc.fields.indexOf(f), 1);
  }));
  return f.id;
}

export function duplicateField(fieldId: Id): Id | null {
  const f = listFields(docStore.doc).find((x) => x.id === fieldId);
  if (!f) return null;
  const copy = { ...clone(f), id: newId('fld'), name: `${f.name} copy` };
  docStore.execute(mutate('Duplicate field', { ids: [] }, (doc) => void doc.fields.push(copy), (doc) => void doc.fields.splice(doc.fields.indexOf(copy), 1)));
  return copy.id;
}

/** Commit new grid data for a field (one undo step; `before` is the encoded data before the edit). */
export function commitFieldData(fieldId: Id, before: string, label = 'Paint field') {
  const f = listFields(docStore.doc).find((x) => x.id === fieldId);
  if (!f) return;
  const after = encodeFloats(fieldGrid(f).data);
  if (after === before) return;
  docStore.execute(fieldCommand(label, fieldId, (x) => (x.data = after), (x) => (x.data = before)));
  requestRender();
}

export function setFieldData(fieldId: Id, data: Float32Array, label: string) {
  const f = listFields(docStore.doc).find((x) => x.id === fieldId);
  if (!f) return;
  const before = f.data, after = encodeFloats(data);
  docStore.execute(fieldCommand(label, fieldId, (x) => (x.data = after), (x) => (x.data = before)));
  requestRender();
}

export async function importFieldImage(fieldId: Id, file: Blob, opts: FieldImportOptions) {
  const f = listFields(docStore.doc).find((x) => x.id === fieldId);
  if (!f) return;
  const bmp = await createImageBitmap(file);
  const cv = new OffscreenCanvas(bmp.width, bmp.height);
  const g = cv.getContext('2d')!;
  g.drawImage(bmp, 0, 0);
  const img = g.getImageData(0, 0, bmp.width, bmp.height);
  setFieldData(fieldId, decodeFieldImage(img.data, bmp.width, bmp.height, f.w, f.h, opts), 'Import field image');
}

/** Selected strokes comb the field along their direction. */
export function fieldFromStrokes(fieldId: Id, strokeIds: Id[], radiusUnits = 40) {
  const f = listFields(docStore.doc).find((x) => x.id === fieldId);
  if (!f) return;
  const scene = currentScene();
  const fieldInv = mat4.invert(mat4.create(), (scene.worldMatrices.get(f.surface) as mat4) ?? mat4.create()) ?? mat4.create();
  const grid = { ...fieldGrid(f), data: fieldGrid(f).data.slice() };
  const polylines: number[][] = [];
  for (const id of strokeIds) {
    const es = scene.strokes.find((s) => s.stroke.id === id);
    if (!es) continue;
    const b = carrierBaked(es.stroke);
    const pl: number[] = [];
    for (let i = 0; i < b.count; i += 2) {
      const o = i * SAMPLE_FLOATS;
      const w = transformPoint(es.model, [b.data[o], b.data[o + 1], b.data[o + 2]]);
      const l = transformPoint(fieldInv, w);
      pl.push(...localToGrid(f, l[0], l[1]));
    }
    polylines.push(pl);
  }
  combFromPolylines(grid, polylines, (radiusUnits / f.size[0]) * f.w, 1);
  setFieldData(fieldId, grid.data, 'Field from strokes');
}
