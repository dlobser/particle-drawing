/**
 * Motion paths (spec "keys"): for selected objects whose position is animated (their own transform
 * tracks, or a parent / group / surface above them, or constraints), the world path over the project
 * is drawn in the viewport with a dot per frame, larger dots on keys, the current frame highlighted.
 * Sampled with the pure evaluator and cached per document revision + selection.
 */
import type { Id, PDDocument, Stroke, Transform } from '../../core';
import { worldToCanvas } from '../../engine/camera';
import { evaluateScene, type EvaluatedScene } from '../../engine/evaluate';
import type { FrameView } from '../../engine/frameCamera';
import { composeTransform, getTranslation, m4mul, transformPoint, type M4 } from '../../engine/scene/xform';
import type { Vec3 } from '../../core';
import { useEditor } from '../state/editorStore';
import { docStore } from '../state/session';
import { create } from 'zustand';

export const useMotionPaths = create<{ on: boolean; maxFrames: number }>()(() => ({ on: true, maxFrames: 600 }));

interface Path {
  id: Id;
  start: number;
  points: Vec3[];
  keys: Set<number>;
}

let cacheKey = '';
let cache: Path[] = [];

const MOVE = /^(transform|constraints|parent)/;

/** Ids (the object, its group chain, its parents) whose tracks can move this object. */
function moverIds(doc: PDDocument, id: Id): Id[] {
  const out: Id[] = [id];
  const s = doc.strokes.find((x) => x.id === id);
  const nodeParent = (n: Id | null | undefined) => doc.nodes.find((x) => x.id === n)?.parent ?? null;
  const climb = (start: Id | null | undefined) => {
    const seen = new Set<Id>();
    let cur = start ?? null;
    while (cur && !seen.has(cur)) {
      seen.add(cur);
      out.push(cur);
      cur = nodeParent(cur);
    }
  };
  if (s) {
    climb(s.surface);
    climb(s.group as Id | undefined);
  } else climb(nodeParent(id));
  return out;
}

function centroid(s: Stroke): Vec3 {
  const p = s.curve.points;
  let x = 0, y = 0, z = 0, n = 0;
  for (let i = 0; i + 2 < p.length; i += 9) {
    x += p[i];
    y += p[i + 1];
    z += p[i + 2];
    n++;
  }
  return n ? [x / n, y / n, z / n] : [0, 0, 0];
}

function positionAt(scene: EvaluatedScene, doc: PDDocument, id: Id): Vec3 | null {
  const w = scene.worldMatrices.get(id);
  if (w) return getTranslation(w);
  const es = scene.strokes.find((x) => x.stroke.id === id);
  const s = es?.stroke ?? doc.strokes.find((x) => x.id === id);
  if (!s) return null;
  const own = s.transform as Transform | undefined;
  const model: M4 = es ? (es.model as M4) : own ? m4mul(scene.strokeParentWorld(s), composeTransform(own)) : (scene.strokeParentWorld(s) as M4);
  return transformPoint(model, centroid(s));
}

function computePaths(): Path[] {
  const doc = docStore.doc;
  const sel = useEditor.getState().selection;
  const key = `${docStore.revision}|${sel.join(',')}`;
  if (key === cacheKey) return cache;
  cacheKey = key;
  cache = [];
  if (!sel.length || !doc.tracks.length) return cache;
  const wanted: { id: Id; keys: Set<number> }[] = [];
  for (const id of sel.slice(0, 16)) {
    const movers = new Set(moverIds(doc, id));
    const tracks = doc.tracks.filter((t) => movers.has(t.target) && MOVE.test(t.path) && t.keys.length > 0 && t.mute !== true);
    if (!tracks.length) continue;
    wanted.push({ id, keys: new Set(tracks.flatMap((t) => t.keys.map((k) => Math.round(k.t)))) });
  }
  if (!wanted.length) return cache;
  const n = Math.min(doc.settings.frames, useMotionPaths.getState().maxFrames);
  const paths: Path[] = wanted.map((w) => ({ id: w.id, start: 0, points: [], keys: w.keys }));
  for (let f = 0; f < n; f++) {
    const scene = evaluateScene(doc, f);
    paths.forEach((p) => p.points.push(positionAt(scene, doc, p.id) ?? [NaN, NaN, NaN]));
  }
  cache = paths;
  return cache;
}

/** Draw the motion paths of the selection (2D overlay, never rendered to files). */
export function drawMotionPaths(g: CanvasRenderingContext2D, fv: FrameView): void {
  if (!useMotionPaths.getState().on) return;
  const paths = computePaths();
  if (!paths.length) return;
  const d = globalThis.devicePixelRatio || 1;
  const frame = Math.round(useEditor.getState().frame);
  for (const p of paths) {
    const pts = p.points.map((w) => (Number.isFinite(w[0]) ? worldToCanvas(w, fv.vp, fv.size) : null));
    g.strokeStyle = 'rgba(255,200,60,0.85)';
    g.lineWidth = 1.5 * d;
    g.beginPath();
    let started = false;
    for (const c of pts) {
      if (!c || c[2] < fv.vp.camera.near) {
        started = false;
        continue;
      }
      if (started) g.lineTo(c[0], c[1]);
      else g.moveTo(c[0], c[1]);
      started = true;
    }
    g.stroke();
    pts.forEach((c, i) => {
      if (!c || c[2] < fv.vp.camera.near) return;
      const f = p.start + i;
      const isKey = p.keys.has(f);
      const isNow = f === frame;
      const r = (isNow ? 4 : isKey ? 3 : 1.2) * d;
      g.fillStyle = isNow ? '#ff5a4f' : isKey ? '#ffd23c' : 'rgba(255,220,120,0.8)';
      g.beginPath();
      g.arc(c[0], c[1], r, 0, Math.PI * 2);
      g.fill();
    });
  }
}
