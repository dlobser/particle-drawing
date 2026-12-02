/**
 * Local stand-in for the parts of Forge the node uses (served by Vite at /forge-harness.html):
 *   - window.LiteGraph.registerNodeType + a minimal node base (inputs, outputs, widgets, data slots)
 *   - RT { time, dt, frame, engine: { gl, texFromCanvas }, requestSave, redraw, toast }
 *   - texFromCanvas copied from Forge's engine.js (one texture per canvas, FLIP_Y, RGBA8, NEAREST)
 *   - a deterministic sequence loop like Forge's SequenceNode: set RT.time = i / fps, evaluate, read back
 * It loads the built node file + engine bundle (dist/forge) and checks exact, repeatable frames.
 * Results are also on window.__harness for scripted checks.
 */
import { createDocument } from '../../core/defaults';
import type { PDDocument, Stroke } from '../../core/types';
import { benchDocument } from '../../engine/dotpass/bench';
import { LINK_CHANNEL, PatchBuilder } from '../protocol';

type Slot = { name: string; type: string; link: number | null; links?: number[]; _pdExposed?: string };
interface FakeNode {
  inputs: Slot[];
  outputs: Slot[];
  widgets: { name: string; value: unknown }[];
  properties: Record<string, unknown>;
  _inData: unknown[];
  _outData: unknown[];
  evaluate(rt: unknown): void;
  isReady(): boolean;
  _info?: { exposed: { name: string }[] } | null;
}

// ---------------------------------------------------------------- LiteGraph shim
const base = {
  addInput(this: FakeNode, name: string, type: string) { (this.inputs ??= []).push({ name, type, link: null }); },
  removeInput(this: FakeNode, i: number) { this.inputs.splice(i, 1); this._inData?.splice(i, 1); },
  disconnectInput(this: FakeNode, i: number) { if (this.inputs[i]) this.inputs[i].link = null; },
  addOutput(this: FakeNode, name: string, type: string) { (this.outputs ??= []).push({ name, type, link: null, links: [] }); },
  addWidget(this: FakeNode, type: string, name: string, value: unknown, callback: unknown, options: unknown) {
    const w = { type, name, value, callback, options: options ?? {} };
    (this.widgets ??= []).push(w);
    return w;
  },
  computeSize(this: FakeNode) { return [240, 30 + 20 * Math.max(this.inputs?.length ?? 0, this.outputs?.length ?? 0) + 22 * (this.widgets?.length ?? 0)]; },
  getInputData(this: FakeNode, i: number) { return (this._inData ??= [])[i]; },
  setOutputData(this: FakeNode, i: number, v: unknown) { (this._outData ??= [])[i] = v; },
  flags: {},
  graph: { setDirtyCanvas() {} },
};
const registry = new Map<string, new () => FakeNode>();
(window as unknown as { LiteGraph: unknown }).LiteGraph = {
  registerNodeType(type: string, ctor: new () => FakeNode) {
    for (const [k, v] of Object.entries(base)) if (!(k in ctor.prototype)) (ctor.prototype as Record<string, unknown>)[k] = v;
    registry.set(type, ctor);
  },
};

// ---------------------------------------------------------------- RT with a WebGL2 engine like Forge's
const glCanvas = document.createElement('canvas');
const gl = glCanvas.getContext('webgl2', { premultipliedAlpha: true })!;
const texCache = new Map<unknown, WebGLTexture>();
const fakeEngine = {
  gl,
  texFromCanvas(canvas: HTMLCanvasElement) {
    if (!canvas || !canvas.width || !canvas.height) return null;
    let t = texCache.get(canvas);
    if (!t) { t = gl.createTexture()!; texCache.set(canvas, t); }
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  },
};
const RT = {
  engine: fakeEngine, time: 0, dt: 0, frame: 0, playing: false, advance: false, capturing: false, RENDER_SIZE: 512,
  requestSave() {}, redraw() {}, toast(m: string) { log('toast: ' + m); },
};

const fbo = gl.createFramebuffer();
function readTex(h: { tex: WebGLTexture; width: number; height: number }): Uint8Array {
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, h.tex, 0);
  const px = new Uint8Array(h.width * h.height * 4);
  gl.readPixels(0, 0, h.width, h.height, gl.RGBA, gl.UNSIGNED_BYTE, px);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return px;
}
function fnv(px: Uint8Array): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < px.length; i++) h = Math.imul(h ^ px[i], 0x01000193) >>> 0;
  return h.toString(16).padStart(8, '0');
}
function show(id: string, px: Uint8Array, w: number, h: number) {
  const c = document.getElementById(id) as HTMLCanvasElement;
  c.width = w; c.height = h;
  const img = new ImageData(w, h);
  for (let y = 0; y < h; y++) img.data.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4); // texture rows are bottom-up
  c.getContext('2d')!.putImageData(img, 0, 0);
}
const logEl = document.getElementById('log')!;
function log(s: string, cls?: string) {
  const line = document.createElement('div');
  line.textContent = s;
  if (cls) line.className = cls;
  logEl.appendChild(line);
  console.log('[harness]', s);
}

// ---------------------------------------------------------------- demo project: strokes + draw-on + an exposed param
export function demoProject(): PDDocument {
  const doc = benchDocument(createDocument(), 6);
  doc.settings.width = 640;
  doc.settings.height = 360;
  doc.settings.fps = 24;
  doc.settings.frames = 24;
  doc.strokes.forEach((s: Stroke, i) => {
    if (i >= 3) return;
    (s as Record<string, unknown>).reveal = { mode: 'whole', head: 1 };
    doc.tracks.push({ id: `trh${i}`, target: s.id, path: 'reveal.head', keys: [{ t: 0, v: 0 }, { t: 12, v: 1 }] });
  });
  doc.exposed = [{ name: 'head 4', target: doc.strokes[3].id, path: 'reveal.head', min: 0, max: 1 }];
  (doc.strokes[3] as Record<string, unknown>).reveal = { mode: 'whole', head: 1 };
  return doc;
}

// ---------------------------------------------------------------- the node under test
let node: FakeNode | null = null;
async function makeNode(): Promise<FakeNode> {
  if (node) return node;
  const useSource = (document.getElementById('source') as HTMLInputElement).checked;
  const url = useSource ? '/src/forge-node/particle_drawing.node.js' : '/dist/forge/particle_drawing.node.js';
  if (useSource) log('note: the source node file still loads ./particle-drawing-engine.js next to it; use dist for a full check');
  await import(/* @vite-ignore */ url);
  const Ctor = registry.get('input/particle_drawing');
  if (!Ctor) throw new Error('node type input/particle_drawing was not registered');
  const n = new Ctor();
  const json = JSON.stringify(demoProject());
  n.properties.project = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  n.properties.live = false;
  // "connect" the depth and id outputs so the node renders them
  n.outputs[1].links = [1];
  n.outputs[2].links = [2];
  const t0 = performance.now();
  while (!n.isReady() && performance.now() - t0 < 20000) {
    n.evaluate(RT);
    await new Promise((r) => setTimeout(r, 30));
  }
  if (!n.isReady()) throw new Error('node did not become ready (see console)');
  log(`node ready in ${Math.round(performance.now() - t0)} ms; pins: ${n.inputs.map((s) => s.name).join(', ') || '(none)'}`);
  node = n;
  return n;
}

type H = { tex: WebGLTexture; width: number; height: number; version: number };
interface FrameStat { frame: number; color: string; depth: string; id: string; alphaPx: number; depthPx: number; depthLevels: number; idCodes: number }

function frameStats(n: FakeNode, frame: number): FrameStat {
  const [c, d, id] = n._outData as H[];
  const cp = readTex(c), dp = readTex(d), ip = readTex(id);
  let alphaPx = 0, depthPx = 0;
  const levels = new Set<number>(), codes = new Set<number>();
  for (let i = 0; i < cp.length; i += 4) {
    if (cp[i + 3] > 0) alphaPx++;
    if (dp[i + 2] === 255) { depthPx++; levels.add(dp[i] * 256 + dp[i + 1]); }
    if (ip[i + 3] === 255) codes.add((ip[i] << 16) | (ip[i + 1] << 8) | ip[i + 2]);
  }
  show('color', cp, c.width, c.height);
  show('depth', dp, d.width, d.height);
  show('ids', ip, id.width, id.height);
  return { frame, color: fnv(cp), depth: fnv(dp), id: fnv(ip), alphaPx, depthPx, depthLevels: levels.size, idCodes: codes.size };
}

/** Like Forge's SequenceNode: exact time per frame, synchronous evaluate, then read the output texture. */
async function sequence(n: FakeNode, frames: number, fps: number): Promise<FrameStat[]> {
  const out: FrameStat[] = [];
  RT.capturing = true;
  for (let i = 0; i < frames; i++) {
    RT.time = i / fps;
    RT.dt = 1 / fps;
    RT.advance = true;
    n.evaluate(RT);
    out.push(frameStats(n, i));
    await new Promise((r) => setTimeout(r, 0)); // Forge awaits captureTexture between frames
  }
  RT.capturing = false;
  return out;
}

const results: Record<string, unknown> = {};
(window as unknown as { __harness: unknown }).__harness = { results, demoProject, run: () => runSequence(), live: () => runLive(), pin: () => runPin() };

async function runSequence() {
  const n = await makeNode();
  const a = await sequence(n, 13, 24);
  const b = await sequence(n, 13, 24);
  let same = true;
  for (let i = 0; i < a.length; i++) {
    const ok = a[i].color === b[i].color && a[i].depth === b[i].depth && a[i].id === b[i].id;
    same &&= ok;
    log(`frame ${String(i).padStart(2)}  color ${a[i].color}/${b[i].color}  depth ${a[i].depth}/${b[i].depth}  id ${a[i].id}/${b[i].id}  alpha px ${a[i].alphaPx}  depth px ${a[i].depthPx} (${a[i].depthLevels} levels)  ids ${a[i].idCodes}`, ok ? 'ok' : 'bad');
  }
  const distinct = new Set(a.map((x) => x.color)).size;
  log(`identical across runs: ${same}; distinct colour frames: ${distinct}/13`, same ? 'ok' : 'bad');
  results.sequence = { same, distinct, a, b };
  return results.sequence;
}

async function runPin() {
  const n = await makeNode();
  const idx = n.inputs.findIndex((s) => s._pdExposed === 'head 4');
  if (idx < 0) { log('no exposed pin "head 4"', 'bad'); return; }
  RT.time = 0.5;
  n.inputs[idx].link = 99;
  const hashes: string[] = [];
  for (const v of [0, 0.5, 1, 0.5]) {
    (n._inData ??= [])[idx] = v;
    n.evaluate(RT);
    hashes.push(frameStats(n, 12).color);
  }
  n.inputs[idx].link = null;
  n.evaluate(RT);
  const ok = hashes[0] !== hashes[2] && hashes[1] === hashes[3];
  log(`exposed pin head 4 = 0 / 0.5 / 1 / 0.5 -> ${hashes.join(' ')}  (changes, and repeats for equal values: ${ok})`, ok ? 'ok' : 'bad');
  results.pin = { hashes, ok };
  return results.pin;
}

async function runLive() {
  const n = await makeNode();
  n.properties.live = true;
  const pd = (n as unknown as { _pd: { link(on: boolean, cb?: () => void): void } })._pd;
  pd.link(true, () => (n as unknown as { _onLinked(): void })._onLinked());
  RT.time = 0.5;
  n.evaluate(RT);
  const before = frameStats(n, 12).color;
  // play the editor: a snapshot, then a colour edit as a patch
  const ch = new BroadcastChannel(LINK_CHANNEL);
  const pb = new PatchBuilder('harness-editor');
  const doc = demoProject();
  ch.postMessage(pb.snapshot(doc, 'harness live doc'));
  await new Promise((r) => setTimeout(r, 100));
  n.evaluate(RT);
  const afterSnap = frameStats(n, 12).color;
  doc.strokes[0].color = [1, 0.9, 0.1, 1];
  ch.postMessage(pb.patch(doc, [doc.strokes[0].id]));
  await new Promise((r) => setTimeout(r, 100));
  n.evaluate(RT);
  const afterPatch = frameStats(n, 12).color;
  ch.close();
  const ok = afterSnap === before && afterPatch !== afterSnap;
  log(`live link: before ${before}, after snapshot ${afterSnap} (same doc), after colour patch ${afterPatch} -> ${ok}`, ok ? 'ok' : 'bad');
  results.live = { before, afterSnap, afterPatch, ok };
  pd.link(false);
  n.properties.live = false;
  return results.live;
}

const guard = (fn: () => Promise<unknown>) => () => fn().catch((e) => log('error: ' + (e as Error).message, 'bad'));
document.getElementById('run')!.onclick = guard(runSequence);
document.getElementById('live')!.onclick = guard(runLive);
document.getElementById('pin')!.onclick = guard(runPin);
