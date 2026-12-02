// particle_drawing.node.js — the Particle Drawing node for Forge ("input/particle_drawing").
//
// Renders a Particle Drawing project at Forge's time into three IMAGE outputs:
//   color   premultiplied RGBA
//   depth   linear view depth packed in 8-bit channels: R coarse (white = near, usable alone),
//           G fine (16 bits over R+G), B = 255 where a stroke is, A = 255. Decode in a shader:
//             float q = floor(c.r * 255.0 + 0.5) * 256.0 + floor(c.g * 255.0 + 0.5);
//             float z = far - q / 65535.0 * (far - near);      // near/far: node's depth range
//   id      stroke id as a 24-bit hash in RGB (A = 255 on strokes, all 0 elsewhere)
//
// The engine (particle-drawing-engine.js, next to this file) is loaded on first use, so Forge starts
// the same with or without WebGPU. It draws with its own WebGPU device into its own canvases;
// evaluate() renders synchronously at exactly the requested time and copies the canvases in with
// RT.engine.texFromCanvas in the same task, so a Sequence → Video render gets exact frames.
// Nothing renders unless the time, the document or a setting changed.
//
// Install: copy this file and particle-drawing-engine.js into web/graph/js/ and add
//   import './particle_drawing.node.js';
// to the imports at the top of web/graph/js/nodes.js. See docs/FORGE_LINK.md in Particle Drawing.

const LG = window.LiteGraph;
const IMG = 'IMAGE';
export const PARTICLE_DRAWING_TYPE = 'input/particle_drawing';
const ENGINE_URL = new URL('./particle-drawing-engine.js', import.meta.url).href;
const THUMB_H = 116;
const TIME_MODES = ['forge clock', 'own timeline', 'number pin'];
const SIZES = ['follow project', 'custom'];
const BACKGROUNDS = ['transparent', 'project'];
const DEFAULTS = {
  project: '', camera: 'Render Camera', size: 'follow project', width: 1920, height: 1080,
  timeMode: 'forge clock', time: 0, quality: 1, passes: 0, background: 'transparent',
  depthNear: 0, depthFar: 0, live: true, watch: false,
};
const LABELS = { passes: 'acc. passes', depthNear: 'depth near', depthFar: 'depth far', timeMode: 'time mode' };
const label = (k) => LABELS[k] || k;

let enginePromise = null;
function loadEngine() {
  if (!enginePromise) enginePromise = import(ENGINE_URL);
  return enginePromise;
}

// Copy a canvas into Forge's texture for it. Premultiplied stays premultiplied (no divide by alpha
// on upload); data passes skip colour conversion so their bytes arrive exactly.
function upload(rt, canvas, data) {
  const gl = rt.engine.gl;
  const pa = gl.getParameter(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL);
  const cs = gl.getParameter(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  if (data) gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  try { return rt.engine.texFromCanvas(canvas); }
  finally {
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, pa);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, cs);
  }
}

function ParticleDrawingNode() {
  this.addOutput('color', IMG);
  this.addOutput('depth', IMG);
  this.addOutput('id', IMG);
  this.properties = Object.assign({}, DEFAULTS, { pins: [] });
  const set = (k, reload) => (v) => {
    this.properties[k] = v;
    this._key = '';
    if (k === 'timeMode') this._syncTimePin();
    if (k === 'live' && this._pd) this._pd.link(!!v, () => this._onLinked());
    if (reload) this._start(true);
    this._save(); this._redraw();
  };
  this.addWidget('text', 'project', DEFAULTS.project, set('project', true));
  this.addWidget('button', '↻ Reload from file', null, () => this._start(true));
  this.addWidget('button', '📂 Choose file…', null, () => this._chooseFile());
  this.addWidget('combo', 'camera', DEFAULTS.camera, set('camera'), { values: ['Render Camera'] });
  this.addWidget('combo', 'size', DEFAULTS.size, set('size'), { values: SIZES });
  this.addWidget('number', 'width', DEFAULTS.width, (v) => set('width')(Math.max(16, Math.round(v))), { min: 16, max: 8192, step: 10, precision: 0 });
  this.addWidget('number', 'height', DEFAULTS.height, (v) => set('height')(Math.max(16, Math.round(v))), { min: 16, max: 8192, step: 10, precision: 0 });
  this.addWidget('combo', label('timeMode'), DEFAULTS.timeMode, set('timeMode'), { values: TIME_MODES });
  this.addWidget('number', 'time', DEFAULTS.time, set('time'), { min: -1e6, max: 1e6, step: 0.1, precision: 3 });
  this.addWidget('slider', 'quality', DEFAULTS.quality, set('quality'), { min: 0.1, max: 4, step: 0.05 });
  this.addWidget('number', label('passes'), DEFAULTS.passes, (v) => set('passes')(Math.max(0, Math.round(v))), { min: 0, max: 256, step: 10, precision: 0 });
  this.addWidget('combo', 'background', DEFAULTS.background, set('background'), { values: BACKGROUNDS });
  this.addWidget('number', label('depthNear'), DEFAULTS.depthNear, set('depthNear'), { min: 0, max: 1e7, step: 10, precision: 1 });
  this.addWidget('number', label('depthFar'), DEFAULTS.depthFar, set('depthFar'), { min: 0, max: 1e7, step: 10, precision: 1 });
  this.addWidget('toggle', 'live link', DEFAULTS.live, set('live'));
  this.addWidget('toggle', 'watch file', DEFAULTS.watch, set('watch'));
  this._outs = {
    color: { tex: null, width: 1, height: 1, version: 0 },
    depth: { tex: null, width: 1, height: 1, version: 0 },
    id: { tex: null, width: 1, height: 1, version: 0 },
  };
  this._key = ''; this._pd = null; this._info = null; this._started = false;
  this._resize();
}
ParticleDrawingNode.title = 'Particle Drawing';
const P = ParticleDrawingNode.prototype;

P._save = function () { if (this._rt) this._rt.requestSave(); };
P._redraw = function () { if (this._rt) this._rt.redraw(); else if (this.graph) this.graph.setDirtyCanvas(true, true); };
P._toast = function (msg, kind) { if (this._rt && this._rt.toast) this._rt.toast(msg, kind); };
P._status = function (msg, color) { this._statusText = msg; this._statusColor = color || '#ffcc66'; this._redraw(); };

P._resize = function () {
  this.size = this.computeSize();
  if (this.size[0] < 240) this.size[0] = 240;
  this.size[1] += THUMB_H;
};

P._widget = function (name) { return (this.widgets || []).find((w) => w.name === name); };

// `time` input only in "number pin" mode
P._syncTimePin = function () {
  const want = this.properties.timeMode === 'number pin';
  const idx = (this.inputs || []).findIndex((s) => s.name === 'time' && !s._pdExposed);
  if (want && idx < 0) this.addInput('time', 'number');
  else if (!want && idx >= 0) { this.disconnectInput(idx); this.removeInput(idx); }
  this._resize();
};

// one number pin per exposed parameter of the loaded project (kept through saves by name)
P._syncExposedPins = function () {
  const exposed = (this._info && this._info.exposed) || [];
  const names = exposed.map((e) => e.name);
  const old = this.properties.pins || [];
  for (let i = (this.inputs || []).length - 1; i >= 0; i--) {
    const s = this.inputs[i];
    if (old.includes(s.name) && s.name !== 'time' && !names.includes(s.name)) { this.disconnectInput(i); this.removeInput(i); }
  }
  for (const n of names) {
    let s = (this.inputs || []).find((x) => x.name === n);
    if (!s) { this.addInput(n, 'number'); s = this.inputs[this.inputs.length - 1]; }
    s._pdExposed = n;
  }
  this.properties.pins = names;
  const cam = this._widget('camera');
  if (cam) cam.options.values = ['Render Camera'].concat(((this._info && this._info.cameras) || []).map((c) => c.name));
  this._resize();
};

P._onLinked = function () {
  this._info = this._pd && this._pd.info();
  this._syncExposedPins();
  this._key = '';
  if (this._info) this._status('live · ' + this._info.title, '#7fd88f');
};

// load (or reload) the engine and the project; async, the outputs stay as they were meanwhile
P._start = async function (force, source) {
  if (this._started && !force) return;
  this._started = true;
  const token = (this._loadToken = (this._loadToken || 0) + 1);
  try {
    if (!('gpu' in navigator)) throw new Error('WebGPU is not available in this browser');
    this._status('loading engine…');
    const mod = await loadEngine();
    if (mod.ENGINE_API_VERSION !== 1) throw new Error('particle-drawing-engine.js is a different version');
    if (!this._pd) this._pd = await mod.createHeadlessEngine({ width: 16, height: 16 });
    const pd = this._pd;
    const src = source || this.properties.project;
    if (src) {
      this._status('loading project…');
      await pd.loadProject(src, source && source.name);
      await pd.whenReady();
    }
    if (token !== this._loadToken) return;
    pd.link(!!this.properties.live, () => this._onLinked());
    this._info = pd.info();
    this._syncExposedPins();
    this._key = '';
    if (this._info) this._status((this._info.title || 'project') + ' · ' + this._info.frames + ' f @ ' + this._info.fps, '#8a929c');
    else this._status(this.properties.live ? 'waiting for the editor (live link)…' : 'no project: set a URL or choose a file');
    this._watch();
  } catch (e) {
    if (token !== this._loadToken) return;
    console.error('[particle drawing]', e);
    this._status('error: ' + e.message, '#ff6b6b');
    this._toast('Particle Drawing: ' + e.message, 'bad');
  }
};

P._chooseFile = function () {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = '.pdraw,.json,application/json';
  inp.onchange = () => { const f = inp.files && inp.files[0]; if (f) this._start(true, f); };
  inp.click();
};

// "watch file": poll the project URL's Last-Modified / ETag once a second and reload when it changes
P._watch = function () {
  clearInterval(this._watchTimer); this._watchTimer = 0;
  const url = this.properties.project;
  if (!this.properties.watch || !url || url.trim().startsWith('{')) return;
  let last = null;
  this._watchTimer = setInterval(async () => {
    if (!this.graph) { clearInterval(this._watchTimer); return; }
    try {
      const r = await fetch(url, { method: 'HEAD', cache: 'no-cache' });
      const tag = r.headers.get('etag') || r.headers.get('last-modified') || r.headers.get('content-length');
      if (last !== null && tag !== last) this._start(true);
      last = tag;
    } catch (e) {}
  }, 1000);
};

P._timeFrame = function (rt) {
  const info = this._info, fps = info ? info.fps : 24, p = this.properties;
  let sec = rt.time || 0;
  if (p.timeMode === 'number pin') {
    const idx = (this.inputs || []).findIndex((s) => s.name === 'time' && !s._pdExposed);
    const v = idx >= 0 ? this.getInputData(idx) : undefined;
    sec = (typeof v === 'number' && !isNaN(v)) ? v : +p.time || 0;
  }
  let f = sec * fps;
  if (p.timeMode === 'own timeline' && info && info.frames > 0) f = ((f % info.frames) + info.frames) % info.frames;
  const r = Math.round(f);
  return Math.abs(f - r) < 1e-6 ? r : f;      // exact frames stay exact
};

P._linked = function (slot) { const o = this.outputs && this.outputs[slot]; return !!(o && o.links && o.links.length); };

P.evaluate = function (RT) {
  this._rt = RT;
  if (!this._started) this._start(false);
  const pd = this._pd, outs = this._outs;
  if (pd && this._info) {
    for (let i = 0; i < (this.inputs || []).length; i++) {
      const s = this.inputs[i];
      if (!s._pdExposed) continue;
      const v = s.link != null ? this.getInputData(i) : undefined;
      pd.setExposed(s._pdExposed, typeof v === 'number' ? v : undefined);
    }
    const p = this.properties;
    const frame = this._timeFrame(RT);
    const passes = ['color'];
    if (this._linked(1)) passes.push('depth');
    if (this._linked(2)) passes.push('id');
    const size = p.size === 'custom' ? { width: +p.width || 512, height: +p.height || 512 } : 'project';
    const range = +p.depthFar > +p.depthNear ? [+p.depthNear, +p.depthFar] : undefined;
    const key = [frame, pd.version, passes.join(), JSON.stringify(size), p.camera, p.quality, p.passes, p.background, range].join('|');
    if (key !== this._key) {
      try {
        const r = pd.renderFrame({ frame }, {
          passes, size, camera: p.camera, quality: +p.quality || 1, accumulation: +p.passes || 0,
          background: p.background, depthRange: range,
        });
        for (const name of passes) {
          const o = outs[name];
          o.tex = upload(RT, r[name], name !== 'color');
          o.width = r.width; o.height = r.height; o.version++;
        }
        this._range = r.depthRange;
        this._thumb(r.color);
        this._key = key;
      } catch (e) {
        this._key = key;
        console.error('[particle drawing] render failed', e);
        this._status('render error: ' + e.message, '#ff6b6b');
      }
    }
  }
  this.setOutputData(0, outs.color.tex ? outs.color : null);
  this.setOutputData(1, outs.depth.tex ? outs.depth : null);
  this.setOutputData(2, outs.id.tex ? outs.id : null);
};

// small copy of the colour output for the node's thumbnail (made in the same task as the render)
P._thumb = function (canvas) {
  if (!canvas) return;
  const c = this._thumbCanvas || (this._thumbCanvas = document.createElement('canvas'));
  const s = Math.min(1, 320 / Math.max(canvas.width, canvas.height));
  c.width = Math.max(1, Math.round(canvas.width * s)); c.height = Math.max(1, Math.round(canvas.height * s));
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, c.width, c.height);
  try { ctx.drawImage(canvas, 0, 0, c.width, c.height); } catch (e) {}
};

P.onDrawForeground = function (ctx) {
  if (this.flags && this.flags.collapsed) return;
  const a = { x: 0, y: this.size[1] - THUMB_H, w: this.size[0], h: THUMB_H };
  const c = this._thumbCanvas;
  if (c && c.width) {
    const s = Math.min(a.w / c.width, a.h / c.height), dw = c.width * s, dh = c.height * s;
    // checkerboard behind, so transparency reads as transparency
    ctx.save();
    ctx.beginPath(); ctx.rect(a.x + (a.w - dw) / 2, a.y + (a.h - dh) / 2, dw, dh); ctx.clip();
    for (let y = 0; y < a.h; y += 8) for (let x = 0; x < a.w; x += 8) {
      ctx.fillStyle = ((x + y) / 8) % 2 ? '#2a2e35' : '#1c2026'; ctx.fillRect(a.x + x, a.y + y, 8, 8);
    }
    ctx.drawImage(c, a.x + (a.w - dw) / 2, a.y + (a.h - dh) / 2, dw, dh);
    ctx.restore();
  }
  if (this._statusText) {
    ctx.fillStyle = this._statusColor || '#ffcc66'; ctx.font = '10px sans-serif';
    ctx.fillText(this._statusText, 8, this.size[1] - THUMB_H - 5);
  }
};

P.onConfigure = function () {
  const p = this.properties;
  for (const k in DEFAULTS) if (p[k] === undefined) p[k] = DEFAULTS[k];
  if (!Array.isArray(p.pins)) p.pins = [];
  for (const w of this.widgets || []) {
    const k = Object.keys(DEFAULTS).find((x) => label(x) === w.name || (x === 'live' && w.name === 'live link') || (x === 'watch' && w.name === 'watch file'));
    if (k) w.value = p[k];
  }
  for (const s of this.inputs || []) if (p.pins.includes(s.name) && s.name !== 'time') s._pdExposed = s.name;
  this._started = false; this._key = '';
  const min = this.computeSize()[1] + THUMB_H;
  if (this.size[1] < min) this.size[1] = min;
};

P.onRemoved = function () {
  clearInterval(this._watchTimer);
  this._loadToken = (this._loadToken || 0) + 1;
  if (this._pd) { try { this._pd.dispose(); } catch (e) {} this._pd = null; }
};

// Sequence → Video: "length: drawing clip" uses the project's length; time is stateless, nothing to reset.
P.clipLength = function () { const i = this._info; return i ? Math.max(1 / i.fps, i.frames / i.fps) : 0.1; };
P.resetClip = function () { this._key = ''; };
// True once the engine and the project are loaded (a Sequence render should wait for it; see FORGE_LINK.md).
P.isReady = function () { return !!(this._pd && this._pd.ready && this._info); };
P.whenReady = async function () {
  for (let i = 0; i < 600 && !this.isReady(); i++) await new Promise((r) => setTimeout(r, 50));
  return this.isReady();
};

P.getExtraMenuOptions = function () {
  return [
    { content: '↻ Reload from file', callback: () => this._start(true) },
    { content: '📂 Choose file…', callback: () => this._chooseFile() },
    { content: (this.properties.live ? '● ' : '○ ') + 'Live link to the editor', callback: () => { this.properties.live = !this.properties.live; const w = this._widget('live link'); if (w) w.value = this.properties.live; if (this._pd) this._pd.link(this.properties.live, () => this._onLinked()); this._save(); } },
  ];
};

if (LG && LG.registerNodeType) LG.registerNodeType(PARTICLE_DRAWING_TYPE, ParticleDrawingNode);
export { ParticleDrawingNode };
