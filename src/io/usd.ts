/**
 * USD out (.usda text): BasisCurves (cubic Bezier) with per-anchor widths and colours, the node
 * hierarchy as Xforms, cameras, and animation as time samples (node transforms, camera focal length,
 * stroke visibility from layer drawings). Units: 1 unit = 1 project px; Y up, cameras look down -Z
 * (same convention as USD).
 */
import { mat4 } from 'gl-matrix';
import { evaluateCurve1D } from '../curves/curve1d';
import type { CameraNode, PDDocument, SceneNode, Stroke } from '../core/types';
import { evaluateScene, type EvaluatedScene } from '../engine/evaluate';

const f = (n: number) => (Math.abs(n) < 1e-12 ? '0' : Number(n.toPrecision(7)).toString());
const tuple = (a: ArrayLike<number>) => `(${Array.from(a, f).join(', ')})`;
const matrix = (m: ArrayLike<number>) => `( ${[0, 4, 8, 12].map((r) => tuple([m[r], m[r + 1], m[r + 2], m[r + 3]])).join(', ')} )`;

export function primName(name: string, id: string): string {
  const base = `${name || 'item'}_${id}`.replace(/[^A-Za-z0-9_]/g, '_');
  return /^[A-Za-z_]/.test(base) ? base : `_${base}`;
}

const sameMatrix = (a: ArrayLike<number>, b: ArrayLike<number>) => {
  for (let i = 0; i < 16; i++) if (Math.abs(a[i] - b[i]) > 1e-7) return false;
  return true;
};

/** Bezier control points in USD order (a0, out0, in1, a1, out1, ... [, inLast? for closed]). */
export function bezierControlPoints(s: Stroke): { points: number[][]; anchors: number; segments: number } {
  const p = s.curve.points;
  const n = Math.floor(p.length / 9);
  const pts: number[][] = [];
  const at = (i: number, k: number) => [p[i * 9 + k * 3], p[i * 9 + k * 3 + 1], p[i * 9 + k * 3 + 2]];
  for (let i = 0; i < n; i++) {
    if (i > 0) pts.push(at(i, 1));
    pts.push(at(i, 0));
    if (i < n - 1 || s.curve.closed) pts.push(at(i, 2));
  }
  if (s.curve.closed && n > 1) pts.push(at(0, 1)); // periodic: wraps back to anchor 0
  return { points: pts, anchors: n, segments: s.curve.closed ? n : n - 1 };
}

function sampleFrames(doc: PDDocument): number[] {
  return Array.from({ length: Math.max(1, Math.floor(doc.settings.frames)) }, (_, i) => i);
}

export function documentToUsda(doc: PDDocument): string {
  const frames = sampleFrames(doc);
  const scenes: EvaluatedScene[] = frames.map((t) => evaluateScene(doc, t));
  const s0 = scenes[0];
  const out: string[] = [];
  out.push('#usda 1.0');
  out.push('(');
  out.push('    defaultPrim = "Root"');
  out.push('    upAxis = "Y"');
  out.push('    metersPerUnit = 0.01');
  out.push(`    timeCodesPerSecond = ${f(doc.settings.fps)}`);
  out.push(`    framesPerSecond = ${f(doc.settings.fps)}`);
  out.push(`    startTimeCode = ${frames[0]}`);
  out.push(`    endTimeCode = ${frames[frames.length - 1]}`);
  out.push('    doc = "Particle Drawing export"');
  out.push(')');
  out.push('');
  out.push('def Xform "Root"');
  out.push('{');

  // local matrix of a node per frame (inverse(parent world) x world)
  const localAt = (n: SceneNode, sc: EvaluatedScene) => {
    const w = sc.worldMatrices.get(n.id) ?? mat4.create();
    const parent = n.parent ? sc.worldMatrices.get(n.parent) : undefined;
    return parent ? mat4.multiply(mat4.create(), mat4.invert(mat4.create(), parent as mat4) ?? mat4.create(), w as mat4) : (w as mat4);
  };
  const xformLines = (n: SceneNode, ind: string): string[] => {
    const mats = scenes.map((sc) => localAt(n, sc));
    const animated = mats.some((m) => !sameMatrix(m, mats[0]));
    if (!animated) return [`${ind}matrix4d xformOp:transform = ${matrix(mats[0])}`, `${ind}uniform token[] xformOpOrder = ["xformOp:transform"]`];
    return [
      `${ind}matrix4d xformOp:transform.timeSamples = {`,
      ...mats.map((m, i) => `${ind}    ${frames[i]}: ${matrix(m)},`),
      `${ind}}`,
      `${ind}uniform token[] xformOpOrder = ["xformOp:transform"]`,
    ];
  };
  const nodeIds = new Set(doc.nodes.map((n) => n.id));
  const children = (pid: string | null) => doc.nodes.filter((n) => (n.parent && nodeIds.has(n.parent) ? n.parent : null) === pid);
  const writeNode = (n: SceneNode, depth: number) => {
    const ind = '    '.repeat(depth);
    const isCam = n.type === 'camera';
    out.push(`${ind}def ${isCam ? 'Camera' : 'Xform'} "${primName(n.name, n.id)}" (`);
    out.push(`${ind}    customData = { string pdId = "${n.id}"\n${ind}                   string pdType = "${n.type}" }`);
    out.push(`${ind})`);
    out.push(`${ind}{`);
    out.push(...xformLines(n, ind + '    '));
    if (isCam) {
      const cams = scenes.map((sc) => (sc.nodes.get(n.id) ?? n) as CameraNode);
      const sensor = Number((n as Record<string, unknown>).sensorHeight ?? 24);
      const aspect = doc.settings.width / doc.settings.height;
      const fls = cams.map((c) => c.focalLength ?? 35);
      if (fls.some((v) => v !== fls[0])) {
        out.push(`${ind}    float focalLength.timeSamples = {`);
        fls.forEach((v, i) => out.push(`${ind}        ${frames[i]}: ${f(v)},`));
        out.push(`${ind}    }`);
      } else out.push(`${ind}    float focalLength = ${f(fls[0])}`);
      out.push(`${ind}    float verticalAperture = ${f(sensor)}`);
      out.push(`${ind}    float horizontalAperture = ${f(sensor * aspect)}`);
      out.push(`${ind}    token projection = "${n.projection === 'orthographic' ? 'orthographic' : 'perspective'}"`);
      out.push(`${ind}    float2 clippingRange = (${f(Number(n.near ?? 1))}, ${f(Number(n.far ?? 100000))})`);
      if (Number(n.focusDistance)) out.push(`${ind}    float focusDistance = ${f(Number(n.focusDistance))}`);
    }
    for (const c of children(n.id)) writeNode(c, depth + 1);
    out.push(`${ind}}`);
  };
  for (const n of children(null)) writeNode(n, 1);

  // strokes grouped by layer; each with its full model matrix (surface world x stroke transform)
  out.push('    def Scope "Layers"');
  out.push('    {');
  const strokeById = new Map(doc.strokes.map((s) => [s.id, s]));
  const strokeMaps = scenes.map((sc) => new Map(sc.strokes.map((es) => [es.stroke.id, es])));
  for (const layer of doc.layers) {
    out.push(`        def Xform "${primName(layer.name, layer.id)}"`);
    out.push('        {');
    const ids = [...new Set(layer.drawings.flatMap((d) => d.strokes))];
    for (const id of ids) {
      const s = strokeById.get(id);
      if (!s || !Array.isArray(s.curve?.points)) continue;
      const cp = bezierControlPoints(s);
      if (cp.anchors < 2) continue;
      const widthCurve = s.channels?.width;
      const widths = Array.from({ length: s.curve.closed ? cp.anchors : cp.segments + 1 }, (_, i) => {
        const u = cp.anchors > 1 ? i / (cp.anchors - 1) : 0;
        return widthCurve ? evaluateCurve1D(widthCurve, Math.min(1, u)) : 4;
      });
      const ind = '            ';
      out.push(`${ind.slice(4)}def BasisCurves "${primName('stroke', s.id)}" (`);
      out.push(`${ind}customData = { string pdId = "${s.id}" }`);
      out.push(`${ind.slice(4)})`);
      out.push(`${ind.slice(4)}{`);
      out.push(`${ind}uniform token type = "cubic"`);
      out.push(`${ind}uniform token basis = "bezier"`);
      out.push(`${ind}uniform token wrap = "${s.curve.closed ? 'periodic' : 'nonperiodic'}"`);
      out.push(`${ind}int[] curveVertexCounts = [${cp.points.length}]`);
      out.push(`${ind}point3f[] points = [${cp.points.map(tuple).join(', ')}]`);
      out.push(`${ind}float[] widths = [${widths.map(f).join(', ')}] (`);
      out.push(`${ind}    interpolation = "varying"`);
      out.push(`${ind})`);
      out.push(`${ind}color3f[] primvars:displayColor = [${tuple(s.color.slice(0, 3))}] (`);
      out.push(`${ind}    interpolation = "constant"`);
      out.push(`${ind})`);
      out.push(`${ind}float[] primvars:displayOpacity = [${f(s.color[3] ?? 1)}] (`);
      out.push(`${ind}    interpolation = "constant"`);
      out.push(`${ind})`);
      // model matrix + visibility over time
      const models = strokeMaps.map((m) => m.get(s.id));
      const firstModel = models.find(Boolean)?.model ?? s0.strokeParentWorld(s);
      const mats = models.map((m) => (m?.model ?? firstModel) as mat4);
      if (mats.some((m) => !sameMatrix(m, mats[0]))) {
        out.push(`${ind}matrix4d xformOp:transform.timeSamples = {`);
        mats.forEach((m, i) => out.push(`${ind}    ${frames[i]}: ${matrix(m)},`));
        out.push(`${ind}}`);
      } else out.push(`${ind}matrix4d xformOp:transform = ${matrix(mats[0])}`);
      out.push(`${ind}uniform token[] xformOpOrder = ["xformOp:transform"]`);
      const vis = models.map((m) => (m ? 'inherited' : 'invisible'));
      if (vis.some((v) => v !== vis[0])) {
        out.push(`${ind}token visibility.timeSamples = {`);
        // write only the changes
        vis.forEach((v, i) => (i === 0 || v !== vis[i - 1]) && out.push(`${ind}    ${frames[i]}: "${v}",`));
        out.push(`${ind}}`);
      } else if (vis[0] === 'invisible') out.push(`${ind}token visibility = "invisible"`);
      out.push(`${ind.slice(4)}}`);
    }
    out.push('        }');
  }
  out.push('    }');
  out.push('}');
  return out.join('\n') + '\n';
}
