/**
 * Document operations for the 3D scene: create surfaces/groups/cameras/rigs, parent and unparent
 * (keep world position), move strokes between surfaces (keep in place), project onto a surface,
 * change surface type (keep or wrap), depth move with size compensation, freeze/reset transforms,
 * bake rig to keys, camera cuts. Every operation is one undo step (a gesture of commands).
 */
import {
  addItem, createNode, identityTransform, setKey, setProperty, SETTINGS_ID, mutate,
  type CameraNode, type Id, type SceneNode, type Stroke, type Transform, type Vec3,
} from '../../core';
import type { CameraState } from '../../engine/camera';
import { evaluateScene } from '../../engine/evaluate';
import { cameraCuts, type CameraCut } from '../../engine/scene/cameras';
import { depthMoveWorld, depthOf, localFromWorld, reparentMatrix, transformPointArray } from '../../engine/scene/depth';
import { eulerNearest } from '../../engine/scene/euler';
import { constraintsOf, strokeParentMatrix, wouldCycle, type ConstraintSet } from '../../engine/scene/hierarchy';
import { intersectSurface, shapeFor, wrapPoint, type SurfaceParams } from '../../engine/scene/surfaces';
import {
  composeTransform, decomposeTRS, getTranslation, m4, m4inv, m4mul, matrixToTransform, normalize, sub, transformNormal, transformPoint, type M4,
} from '../../engine/scene/xform';
import { useEditor } from '../state/editorStore';
import { docStore, requestRender } from '../state/session';
import { paneScene, setCreateSurfaceImpl } from './paneControl';
import { currentScene } from './sceneCache';
import { useView3d } from './view3dStore';

const doc = () => docStore.doc;
const nodeById = (id: Id) => doc().nodes.find((n) => n.id === id);
const strokeById = (id: Id) => doc().strokes.find((s) => s.id === id);
const worldOf = (id: Id | null | undefined): M4 => (id ? ((currentScene().worldMatrices.get(id) as M4 | undefined) ?? m4()) : m4());

function gesture<T>(label: string, fn: () => T): T {
  // nested inside a caller's gesture: join it (one undo step for the caller's whole operation)
  if (docStore.history.inGesture) {
    const r = fn();
    requestRender();
    return r;
  }
  docStore.beginGesture(label);
  try {
    const r = fn();
    docStore.endGesture();
    requestRender();
    return r;
  } catch (e) {
    docStore.cancelGesture();
    throw e;
  }
}

/** World a stroke's points live in: surface world carried by its group (engine/scene/hierarchy.ts). */
function strokeParent(s: Stroke): M4 {
  return currentScene().strokeParentWorld(s) as M4;
}

/** Strokes' model matrix (parent world x own transform). */
function strokeModel(s: Stroke): M4 {
  const own = s.transform as Transform | undefined;
  return own ? m4mul(strokeParent(s), composeTransform(own)) : strokeParent(s);
}

/**
 * Put strokes into a group (null = no group). keepWorld (default): the stroke's own transform is
 * recomputed so nothing moves on screen; afterwards the stroke follows the group's transform and keys.
 */
export function setStrokeGroup(strokeIds: Id[], groupId: Id | null, keepWorld = true, inGesture = false): void {
  const scene = currentScene();
  const run = () => {
    for (const id of strokeIds) {
      const s = strokeById(id);
      if (!s || (s.group ?? null) === groupId) continue;
      const oldModel = strokeModel(s);
      docStore.execute(setProperty(id, 'group', groupId ?? undefined, groupId ? 'Group' : 'Ungroup'));
      if (!keepWorld) continue;
      const newParent = strokeParentMatrix(scene.nodes, { ...s, group: groupId ?? undefined } as Stroke, (n) => worldOf(n));
      const local = m4mul(m4inv(newParent), oldModel);
      const own = s.transform as Transform | undefined;
      docStore.execute(setProperty(id, 'transform', isIdentity(local) && !own ? undefined : matrixToTransform(local, own), groupId ? 'Group' : 'Ungroup'));
    }
  };
  if (inGesture) run();
  else gesture(groupId ? 'Group' : 'Ungroup', run);
}

function isIdentity(m: ArrayLike<number>): boolean {
  for (let i = 0; i < 16; i++) if (Math.abs(m[i] - (i % 5 === 0 ? 1 : 0)) > 1e-9) return false;
  return true;
}

// ------------------------------------------------------------------ creation

export function addNode(type: string, fields: Partial<SceneNode> = {}, label?: string): Id {
  const n = createNode(type, fields);
  docStore.execute(addItem('nodes', n, undefined, label ?? `Add ${n.name}`));
  return n.id;
}

/** New surface node; becomes the active surface. */
export function createSurface(shape: string, name: string, transform: Transform = identityTransform(), extra: Record<string, unknown> = {}): Id {
  const id = gesture(`New ${shape}`, () => addNode('surface', { name, shape, transform, ...extra } as Partial<SceneNode>));
  useView3d.setState({ activeSurfaceId: id });
  return id;
}
setCreateSurfaceImpl((shape, name, transform, extra) => createSurface(shape, name, transform, extra));

/** A surface in front of the render camera (the one the view under the cursor looks through) sized to read well in the frame. */
export function createSurfaceInView(shape: 'plane' | 'sphere' | 'cylinder'): Id {
  const scene = paneScene(useView3d.getState().activePane, currentScene());
  const cam = scene.camera?.world as M4 | undefined;
  const h = doc().settings.height;
  const t = identityTransform();
  if (shape !== 'plane') {
    const r = h * 0.3;
    t.s = [r, r, r];
  }
  if (cam && shape === 'plane') {
    // a plane through the origin facing the render camera
    return createSurface(shape, 'Plane', localFromWorld(rotationOnly(cam), null));
  }
  const extra: Record<string, unknown> = shape === 'cylinder' ? { extent: 'open', halfHeight: 1.5 } : {};
  return createSurface(shape, shape === 'sphere' ? 'Sphere' : 'Cylinder', t, extra);
}

function rotationOnly(w: ArrayLike<number>): M4 {
  const d = decomposeTRS(w);
  const m = m4();
  for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) m[c * 4 + r] = d.r[r][c];
  return m;
}

export function createGroup(name = 'Group', parent: Id | null = null): Id {
  return gesture('New group', () => addNode('group', { name, parent }));
}

// ------------------------------------------------------------------ parenting

/**
 * Parent nodes (and/or strokes, whose parent is their `surface`) under `parentId` (null = world).
 * keepWorld (default): local transforms are recomputed so nothing moves.
 */
export function setParent(ids: Id[], parentId: Id | null, keepWorld = true): void {
  const scene = currentScene();
  const parentWorld = parentId ? worldOf(parentId) : null;
  gesture(parentId ? 'Parent' : 'Unparent', () => {
    for (const id of ids) {
      const n = nodeById(id);
      if (n) {
        if (id === parentId || wouldCycle(scene.nodes, id, parentId)) continue;
        const world = worldOf(id);
        docStore.execute(setProperty(id, 'parent', parentId, 'Parent'));
        if (keepWorld) docStore.execute(setProperty(id, 'transform', localFromWorld(world, parentWorld, n.transform), 'Parent'));
        continue;
      }
      const s = strokeById(id);
      if (!s) continue;
      // strokes: a group carries them (stroke.group); any other node becomes their surface
      if (!parentId || nodeById(parentId)?.type === 'group') setStrokeGroup([id], parentId, keepWorld, true);
      else moveStrokeTo(s, parentId);
    }
  });
}

/** p' = inverse(new.world) x old.world x p for the stroke's points, raw data and normals. */
function moveStrokeTo(s: Stroke, newParent: Id) {
  if (s.surface === newParent) return;
  const own = s.transform as Transform | undefined;
  const ownM = own ? composeTransform(own) : m4();
  const oldModel = m4mul(strokeParent(s), ownM);
  const newModel = m4mul(strokeParentMatrix(currentScene().nodes, { ...s, surface: newParent } as Stroke, (n) => worldOf(n)), ownM);
  const m = reparentMatrix(oldModel, newModel);
  const curve = { ...s.curve, points: round(transformPointArray(s.curve.points, m)) };
  docStore.execute(setProperty(s.id, 'curve', curve, 'Move to surface'));
  if (s.raw) {
    const stride = s.raw.layout ? s.raw.layout.split(' ').length : 8;
    docStore.execute(setProperty(s.id, 'raw', { ...s.raw, data: round(transformPointArray(s.raw.data, m, stride, 0)) }, 'Move to surface'));
  }
  if (Array.isArray(s.normals)) {
    const inv = m4inv(m);
    const n = s.normals as number[];
    const out: number[] = [];
    for (let i = 0; i + 2 < n.length; i += 3) out.push(...transformNormal(inv, [n[i], n[i + 1], n[i + 2]]).map((v) => Math.round(v * 1e5) / 1e5));
    docStore.execute(setProperty(s.id, 'normals', out, 'Move to surface'));
  }
  docStore.execute(setProperty(s.id, 'surface', newParent, 'Move to surface'));
}

/** Move strokes to another surface keeping them exactly where they are. */
export function moveStrokesToSurface(strokeIds: Id[], surfaceId: Id): void {
  gesture('Move to surface', () => {
    for (const id of strokeIds) {
      const s = strokeById(id);
      if (s) moveStrokeTo(s, surfaceId);
    }
  });
}

/**
 * Project strokes onto a surface: every point (anchor and handles) dropped onto the shape, along
 * the surface normal (closest point) or along the camera view; then the strokes belong to it.
 */
export function projectStrokesOntoSurface(strokeIds: Id[], surfaceId: Id, mode: 'normal' | 'view', cam?: CameraState): void {
  const target = nodeById(surfaceId);
  if (!target) return;
  const tw = worldOf(surfaceId);
  const inv = m4inv(tw);
  const shape = shapeFor(target as unknown as SurfaceParams);
  const camPos = cam ? getTranslation(cam.world) : null;
  gesture('Project onto surface', () => {
    for (const id of strokeIds) {
      const s = strokeById(id);
      if (!s) continue;
      const model = strokeModel(s);
      const pts = s.curve.points.slice();
      const normals: number[] = [];
      for (let i = 0; i + 2 < pts.length; i += 3) {
        const w = transformPoint(model, [pts[i], pts[i + 1], pts[i + 2]]);
        let local: Vec3;
        if (mode === 'view' && camPos) {
          const dir = cam!.projection === 'orthographic' ? normalize([-cam!.world[8], -cam!.world[9], -cam!.world[10]]) : normalize(sub(w, camPos));
          const origin = cam!.projection === 'orthographic' ? sub(w, dir.map((v) => v * 1e5) as Vec3) : camPos;
          const hit = intersectSurface(target, tw, { origin, dir });
          local = hit ? hit.point : shape.project(transformPoint(inv, w));
        } else local = shape.project(transformPoint(inv, w));
        pts[i] = local[0];
        pts[i + 1] = local[1];
        pts[i + 2] = local[2];
        if ((i / 3) % 3 === 0) normals.push(...shape.frame(local).normal);
      }
      docStore.execute(setProperty(id, 'curve', { ...s.curve, points: round(pts) }, 'Project onto surface'));
      docStore.execute(setProperty(id, 'normals', round(normals), 'Project onto surface'));
      if (s.transform) docStore.execute(setProperty(id, 'transform', undefined, 'Project onto surface'));
      docStore.execute(setProperty(id, 'surface', surfaceId, 'Project onto surface'));
    }
  });
}

/**
 * Change a surface's shape. 'keep' re-parents only (strokes stay exactly in place); 'wrap' maps
 * plane coordinates onto the sphere/cylinder (or back) so a flat drawing bends around. Switching
 * from a plane, the new shape gets a radius from the drawing's extent and sits behind the plane so
 * its front touches where the plane was.
 */
export function changeSurfaceType(surfaceId: Id, shape: 'plane' | 'sphere' | 'cylinder', mode: 'keep' | 'wrap'): void {
  const n = nodeById(surfaceId);
  if (!n) return;
  const from = (n.shape as string) ?? 'plane';
  if (from === shape) return;
  const strokes = doc().strokes.filter((s) => s.surface === surfaceId);
  const oldT = n.transform;
  const oldWorld = worldOf(surfaceId);
  const parentWorld = n.parent ? worldOf(n.parent) : m4();
  // radius (in the old local units) from the strokes' extent
  let extent = 0;
  for (const s of strokes) for (let i = 0; i + 2 < s.curve.points.length; i += 9) extent = Math.max(extent, Math.abs(s.curve.points[i]), Math.abs(s.curve.points[i + 1]));
  const R = from === 'plane' ? Math.max(100, extent / (Math.PI / 2)) : 1;
  let newLocal: M4;
  if (from === 'plane') {
    // unit shape scaled by R, centre pushed back by R along local -Z
    const S = m4();
    S[0] = S[5] = S[10] = R;
    S[14] = -R;
    newLocal = m4mul(composeTransform(oldT), S);
  } else if (shape === 'plane') {
    // plane through the front point, unit = 1 / R of the old scale
    const S = m4();
    S[14] = 1;
    newLocal = m4mul(composeTransform(oldT), S);
  } else newLocal = composeTransform(oldT);
  const newT = matrixToTransform(newLocal, oldT);
  const newWorld = m4mul(parentWorld, newLocal);
  gesture(`Change surface to ${shape}`, () => {
    docStore.execute(setProperty(surfaceId, 'shape', shape, 'Change surface type'));
    docStore.execute(setProperty(surfaceId, 'transform', newT, 'Change surface type'));
    for (const s of strokes) {
      let pts: number[];
      if (mode === 'keep') pts = transformPointArray(s.curve.points, reparentMatrix(oldWorld, newWorld));
      else {
        pts = s.curve.points.slice();
        const unitR = from === 'plane' ? R : 1;
        for (let i = 0; i + 2 < pts.length; i += 3) {
          // old local -> unit coordinates of the new shape (plane units = old radius)
          const q = wrapPoint([pts[i], pts[i + 1], pts[i + 2]], from, shape, unitR);
          pts[i] = q[0];
          pts[i + 1] = q[1];
          pts[i + 2] = q[2];
        }
      }
      docStore.execute(setProperty(s.id, 'curve', { ...s.curve, points: round(pts) }, 'Change surface type'));
      if (s.raw) {
        const stride = s.raw.layout ? s.raw.layout.split(' ').length : 8;
        const m = reparentMatrix(oldWorld, newWorld);
        if (mode === 'keep') docStore.execute(setProperty(s.id, 'raw', { ...s.raw, data: round(transformPointArray(s.raw.data, m, stride, 0)) }, 'Change surface type'));
        else {
          // wrap the raw recording the same way, so resample / restore raw / re-run dynamics stay on the new shape
          const data = s.raw.data.slice();
          const unitR = from === 'plane' ? R : 1;
          for (let i = 0; i + 2 < data.length; i += stride) {
            const q = wrapPoint([data[i], data[i + 1], data[i + 2]], from, shape, unitR);
            data[i] = q[0];
            data[i + 1] = q[1];
            data[i + 2] = q[2];
          }
          docStore.execute(setProperty(s.id, 'raw', { ...s.raw, data: round(data) }, 'Change surface type'));
        }
      }
      if (mode === 'wrap' && Array.isArray(s.normals)) {
        // per-anchor normals from the new shape
        const sh = shapeFor({ ...(n as unknown as SurfaceParams), shape } as SurfaceParams);
        const normals: number[] = [];
        const wrapped = docStore.doc.strokes.find((x) => x.id === s.id)?.curve.points ?? s.curve.points;
        for (let i = 0; i + 2 < wrapped.length; i += 9) normals.push(...sh.frame([wrapped[i], wrapped[i + 1], wrapped[i + 2]]).normal.map((v) => Math.round(v * 1e5) / 1e5));
        docStore.execute(setProperty(s.id, 'normals', normals, 'Change surface type'));
      }
    }
  });
}

// ------------------------------------------------------------------ depth

/**
 * Move a node in depth so its pivot is `newDistance` from the camera. With compensation (default,
 * perspective) it is scaled about the camera position by newDistance / oldDistance so nothing
 * changes on screen through that camera. Orthographic: plain move.
 */
export function depthMove(id: Id, newDistance: number, cam: CameraState, compensate = useView3d.getState().depthCompensate, inGesture = false): void {
  const n = nodeById(id);
  if (!n) return;
  const world = worldOf(id);
  const pivot = getTranslation(world);
  const moved = depthMoveWorld(world, pivot, { world: cam.world, projection: cam.projection }, newDistance, compensate);
  const parentWorld = n.parent ? worldOf(n.parent) : null;
  const t = localFromWorld(moved, parentWorld, n.transform);
  if (inGesture) docStore.execute(setProperty(id, 'transform', t, 'Depth'));
  else gesture('Move in depth', () => docStore.execute(setProperty(id, 'transform', t, 'Depth')));
}

export function nodeDepth(id: Id, cam: CameraState): number {
  return depthOf(getTranslation(worldOf(id)), { world: cam.world, projection: cam.projection });
}

// ------------------------------------------------------------------ transforms

export function resetTransform(id: Id): void {
  gesture('Reset transform', () => docStore.execute(setProperty(id, 'transform', identityTransform(), 'Reset transform')));
}

/**
 * Freeze transforms: push a node's local matrix into its children (nodes and strokes) and reset
 * it to identity; for a stroke, bake its own transform into its points.
 */
export function freezeTransform(id: Id): void {
  const n = nodeById(id);
  const s = n ? undefined : strokeById(id);
  gesture('Freeze transforms', () => {
    if (s) {
      const own = s.transform as Transform | undefined;
      if (!own) return;
      docStore.execute(setProperty(id, 'curve', { ...s.curve, points: round(transformPointArray(s.curve.points, composeTransform(own))) }, 'Freeze'));
      docStore.execute(setProperty(id, 'transform', undefined, 'Freeze'));
      return;
    }
    if (!n) return;
    const M = composeTransform(n.transform);
    for (const c of doc().nodes.filter((x) => x.parent === id)) {
      docStore.execute(setProperty(c.id, 'transform', matrixToTransform(m4mul(M, composeTransform(c.transform)), c.transform), 'Freeze'));
    }
    for (const st of doc().strokes.filter((x) => x.surface === id)) {
      const own = st.transform as Transform | undefined;
      if (own) docStore.execute(setProperty(st.id, 'transform', matrixToTransform(m4mul(M, composeTransform(own)), own), 'Freeze'));
      else docStore.execute(setProperty(st.id, 'curve', { ...st.curve, points: round(transformPointArray(st.curve.points, M)) }, 'Freeze'));
    }
    docStore.execute(setProperty(id, 'transform', { ...identityTransform(), order: n.transform.order }, 'Freeze'));
  });
}

// ------------------------------------------------------------------ constraints and rigs

export function setConstraint<K extends keyof ConstraintSet>(id: Id, kind: K, value: ConstraintSet[K] | undefined): void {
  const n = nodeById(id);
  if (!n) return;
  const cur = { ...constraintsOf(n) };
  if (value === undefined) delete cur[kind];
  else cur[kind] = value;
  gesture(value ? 'Add constraint' : 'Remove constraint', () => docStore.execute(setProperty(id, 'constraints', cur, 'Constraint')));
}

export type RigPreset = 'orbit' | 'crane' | 'dolly' | 'handheld';

/**
 * Rig presets around a camera (the active render camera by default). Keeps the camera's current
 * world position; rig groups are inserted above it.
 *  orbit:    Orbit (rotate Y) > Boom (tilt X, height) > Dolly (distance Z) > camera
 *  crane:    Crane base > Arm (tilt, pan) > camera at the arm's end
 *  dolly:    Dolly track group > camera, with a look-at to a new Target locator
 *  handheld: noise constraint on the camera's rotation (seeded)
 */
export function addRig(preset: RigPreset, cameraId?: Id): void {
  const scene = currentScene();
  const camId = cameraId ?? scene.camera?.node.id;
  const cam = camId ? (nodeById(camId) as CameraNode | undefined) : undefined;
  if (!cam || !camId) return;
  const camWorld = worldOf(camId);
  const camPos = getTranslation(camWorld);
  gesture(`Add ${preset} rig`, () => {
    if (preset === 'handheld') {
      const c = { ...constraintsOf(cam), noise: { amplitude: [0.6, 0.8, 0.3] as Vec3, frequency: 0.7, seed: Math.floor(Math.random() * 1000) + 1, weight: 1 } };
      docStore.execute(setProperty(camId, 'constraints', c, 'Handheld'));
      return;
    }
    const oldParent = cam.parent;
    const chain: Id[] = [];
    if (preset === 'orbit') {
      const dist = Math.hypot(camPos[0], camPos[2]);
      const yaw = (Math.atan2(camPos[0], camPos[2]) * 180) / Math.PI;
      chain.push(addNode('group', { name: 'Orbit', parent: oldParent, transform: { ...identityTransform(), r: [0, yaw, 0] } }));
      chain.push(addNode('group', { name: 'Boom', parent: chain[0], transform: { ...identityTransform(), t: [0, camPos[1], 0] } }));
      chain.push(addNode('group', { name: 'Dolly', parent: chain[1], transform: { ...identityTransform(), t: [0, 0, dist] } }));
    } else if (preset === 'crane') {
      chain.push(addNode('group', { name: 'Crane', parent: oldParent, transform: { ...identityTransform(), t: [camPos[0], 0, camPos[2] - 600] } }));
      chain.push(addNode('group', { name: 'Arm', parent: chain[0], transform: { ...identityTransform(), t: [0, camPos[1], 600] } }));
    } else {
      chain.push(addNode('group', { name: 'Dolly track', parent: oldParent, transform: { ...identityTransform(), t: camPos } }));
      const target = addNode('group', { name: 'Target', parent: null, transform: identityTransform() });
      const c = { ...constraintsOf(cam), lookAt: { target, weight: 1 } };
      docStore.execute(setProperty(camId, 'constraints', c, 'Look at'));
    }
    const last = chain[chain.length - 1];
    // re-evaluate to get the new parent's world, then keep the camera where it was
    const s2 = evaluateScene(docStore.doc, useEditor.getState().frame);
    const pw = (s2.worldMatrices.get(last) as M4 | undefined) ?? m4();
    docStore.execute(setProperty(camId, 'parent', last, 'Rig'));
    docStore.execute(setProperty(camId, 'transform', localFromWorld(camWorld, pw, cam.transform), 'Rig'));
  });
}

/**
 * Bake rig: collapse hierarchy and constraints into plain transform keys on the camera (one per
 * frame in [from, to]), then unparent it and remove its constraints. Euler angles are kept
 * continuous between frames.
 */
export function bakeRig(cameraId: Id, from = 0, to = doc().settings.frames - 1): void {
  const cam = nodeById(cameraId);
  if (!cam) return;
  const keys: { t: number; tr: Transform }[] = [];
  let prev: Transform | undefined = cam.transform;
  for (let f = from; f <= to; f++) {
    const s = evaluateScene(docStore.doc, f);
    const w = s.worldMatrices.get(cameraId);
    if (!w) continue;
    const tr: Transform = matrixToTransform(w, { ...identityTransform(), order: cam.transform.order });
    if (prev) tr.r = eulerNearest(tr.r, prev.r, tr.order);
    keys.push({ t: f, tr });
    prev = tr;
  }
  gesture('Bake rig', () => {
    // drop existing transform tracks on the camera
    const old = doc().tracks.filter((t) => t.target === cameraId && t.path.startsWith('transform'));
    if (old.length) {
      const removed = old.map((t) => ({ t, i: doc().tracks.indexOf(t) }));
      docStore.execute(
        mutate('Remove transform tracks', { ids: [cameraId], structural: true },
          (d) => { for (const r of removed) d.tracks.splice(d.tracks.indexOf(r.t), 1); },
          (d) => { for (const r of [...removed].sort((a, b) => a.i - b.i)) d.tracks.splice(r.i, 0, r.t); }),
      );
    }
    for (const k of keys) {
      docStore.execute(setKey(cameraId, 'transform.t', k.t, k.tr.t.map(r4)));
      docStore.execute(setKey(cameraId, 'transform.r', k.t, k.tr.r.map(r4)));
      docStore.execute(setKey(cameraId, 'transform.s', k.t, k.tr.s.map(r4)));
    }
    docStore.execute(setProperty(cameraId, 'parent', null, 'Bake rig'));
    docStore.execute(setProperty(cameraId, 'constraints', {}, 'Bake rig'));
    if (keys[0]) docStore.execute(setProperty(cameraId, 'transform', keys[0].tr, 'Bake rig'));
  });
}

// ------------------------------------------------------------------ cameras

export function addRenderCamera(): Id {
  const scene = currentScene();
  const src = scene.camera?.node;
  const w = scene.camera?.world as M4 | undefined;
  return gesture('New camera', () =>
    addNode('camera', {
      name: `Camera ${doc().nodes.filter((n) => n.type === 'camera').length + 1}`,
      transform: w ? matrixToTransform(w) : identityTransform(),
      ...(src ? { focalLength: src.focalLength, focusDistance: src.focusDistance } : {}),
    } as Partial<SceneNode>),
  );
}

export function setCameraCut(frame: number, cameraId: Id | null): void {
  const cuts = cameraCuts(doc().settings).filter((c) => Math.abs(c.t - frame) > 1e-6);
  if (cameraId) cuts.push({ t: frame, camera: cameraId });
  cuts.sort((a, b) => a.t - b.t);
  gesture(cameraId ? 'Camera cut' : 'Remove camera cut', () => docStore.execute(setProperty(SETTINGS_ID, 'cameraCuts', cuts as CameraCut[], 'Camera cut')));
}

const r4 = (v: number) => Math.round(v * 1e4) / 1e4;
function round(a: number[]): number[] {
  return a.map(r4);
}

export { strokeModel };
