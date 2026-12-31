import { describe, expect, it } from 'vitest';
import { createDocument, FORMAT_VERSION, MIGRATIONS, type PDDocument, type Stroke } from '../core';
import { argsToDisplay, buildFfmpegArgs } from './ffmpeg';
import { ffmpegPattern, formatName, isSafeRelativePath, nextVersionName, splitProjectName } from './naming';
import { documentToPackage, packageToDocument, readPdraw, unzipPackage, writePdraw, isZip } from './package/pdraw';
import { validateSchema } from './schema';
import { documentToSvg, parsePathData, svgToStrokes } from './svg';
import { bakedPolylines, polylinesToCsv } from './polyline';
import { documentToUsda } from './usd';
import { parsePreset, presetToJson } from './presets';

/** Values that survive float32 exactly, so a package round trip can deep-equal. */
const f32 = (n: number) => Math.fround(n);

function testDoc(): PDDocument {
  const doc = createDocument({ width: 400, height: 200, frames: 12 });
  const layer = doc.layers[0];
  const home = doc.nodes.find((n) => n.type === 'surface')!;
  const stroke: Stroke = {
    id: 'k1',
    kind: 'ink',
    surface: home.id,
    look: doc.looks[1].id,
    color: [0.25, 0.5, 0.75, 1],
    seed: 42,
    // straight line (-100,0) -> (100,0); handles on the line
    curve: { type: 'bezier', closed: false, count: 2, points: [-100, 0, 0, -100, 0, 0, -50, 0, 0, 100, 0, 0, 50, 0, 0, 100, 0, 0] },
    raw: { layout: 'x y z pressure tiltX tiltY twist t', count: 2, data: [-100, 0, 0, 0.5, 0, 0, 0, 0, 100, 0, 0, 0.25, 0, 0, 0, 16] },
    channels: { width: { keys: [[0, 10], [1, 10]] }, opacity: { keys: [[0, 1], [1, 1]] } },
    futureField: { nested: [1, 2, 3], text: 'kept' },
    normals: [0, 0, 1, 0, 0, 1].map(f32),
  };
  doc.strokes.push(stroke);
  layer.drawings[0].strokes.push('k1');
  doc.assets.push({ id: 'a1', name: 'dot.png', file: 'assets/dot.png', dataUrl: 'data:image/png;base64,iVBORw0KGgo=' });
  doc.fields.push({ id: 'f1', grid: Array.from({ length: 100 }, (_, i) => f32(i * 0.1)), size: [10, 10] });
  (doc as Record<string, unknown>).unknownTopLevel = { a: 1 };
  (doc.settings as Record<string, unknown>).name = 'shot';
  return doc;
}

describe('naming template', () => {
  it('formats the default template with padding and safe parts', () => {
    expect(formatName('{project}_{camera}_{pass}.{frame:05}.png', { project: 'my shot', camera: 'Cam/1', pass: 'beauty', frame: 7 })).toBe('my_shot_Cam_1_beauty.00007.png');
    expect(formatName('{frame:4}|{missing}', { frame: 12 })).toBe('  12|{missing}');
    expect(formatName('{frame:03}', { frame: -5 })).toBe('-005');
  });
  it('makes ffmpeg patterns and checks relative paths', () => {
    expect(ffmpegPattern('{project}.{frame:05}.png', { project: 'a' })).toBe('a.%05d.png');
    expect(isSafeRelativePath('shot/a.png')).toBe(true);
    expect(isSafeRelativePath('../a.png')).toBe(false);
    expect(isSafeRelativePath('C:/x.png')).toBe(false);
    expect(isSafeRelativePath('/etc/passwd')).toBe(false);
  });
  it('versions project names', () => {
    expect(nextVersionName('shot')).toBe('shot_v002');
    expect(nextVersionName('shot_v002')).toBe('shot_v003');
    expect(nextVersionName('shot_v0099')).toBe('shot_v0100');
    expect(splitProjectName('dir/shot_v002.pdraw.json')).toEqual({ base: 'shot_v002', ext: '.pdraw.json' });
  });
});

describe('ffmpeg argv builder', () => {
  const base = { framesIn: 'renders/s/s.%05d.png', start: 1, fps: 24, out: 'out file.mp4' };
  it('h264 high: argv array, BT.709, odd-size pad, aq-mode', () => {
    const a = buildFfmpegArgs({ ...base, codec: 'h264', quality: 'high' });
    expect(a.slice(0, 8)).toEqual(['ffmpeg', '-y', '-framerate', '24', '-start_number', '1', '-i', 'renders/s/s.%05d.png']);
    expect(a).toContain('libx264');
    expect(a[a.indexOf('-crf') + 1]).toBe('14');
    expect(a[a.indexOf('-vf') + 1]).toBe('pad=ceil(iw/2)*2:ceil(ih/2)*2,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p');
    expect(a).toContain('aq-mode=3');
    expect(a.at(-1)).toBe('out file.mp4'); // spaces stay inside one argument
    expect(argsToDisplay(a)).toContain('"out file.mp4"');
  });
  it('h265 10-bit hvc1, prores 422 HQ and 4444 alpha, audio mapping', () => {
    const h = buildFfmpegArgs({ ...base, codec: 'h265', quality: 'draft' });
    expect(h).toEqual(expect.arrayContaining(['libx265', 'hvc1', '-crf', '26']));
    expect(h[h.indexOf('-vf') + 1]).toMatch(/format=yuv420p10le$/);
    const p = buildFfmpegArgs({ ...base, codec: 'prores' });
    expect(p[p.indexOf('-profile:v') + 1]).toBe('3');
    expect(p[p.indexOf('-vf') + 1]).toMatch(/format=yuv422p10le$/);
    const p4 = buildFfmpegArgs({ ...base, codec: 'prores4444', audioIn: 'a.wav' });
    expect(p4[p4.indexOf('-vf') + 1]).toMatch(/format=yuva444p10le$/);
    expect(p4).toEqual(expect.arrayContaining(['-i', 'a.wav', '-map', '1:a:0', 'pcm_s16le', '-shortest']));
  });
});

describe('.pdraw package', () => {
  it('round-trips the document exactly (unknown fields, buffers, assets)', () => {
    const doc = testDoc();
    const before = JSON.parse(JSON.stringify(doc));
    const bytes = writePdraw(doc, { preview: new Uint8Array([1, 2, 3]) });
    expect(isZip(bytes)).toBe(true);
    const files = unzipPackage(bytes);
    expect([...files.keys()].sort()).toEqual(['assets/dot.png', 'buffers/fields-0001.bin', 'buffers/strokes-0001.bin', 'project.json', 'thumbs/preview.png']);
    const pj = JSON.parse(new TextDecoder().decode(files.get('project.json')));
    expect(pj.strokes[0].curve.points).toMatchObject({ buffer: 0, offset: 0, stride: 36, length: 18 });
    expect(pj.strokes[0].raw).toMatchObject({ buffer: 0, layout: 'x y z pressure tiltX tiltY twist t', count: 2 });
    expect(pj.strokes[0].raw.data).toBeUndefined();
    expect(pj.fields[0].grid).toMatchObject({ buffer: 1, offset: 0, length: 100 });
    expect(pj.assets[0].dataUrl).toBeUndefined();
    const back = readPdraw(bytes);
    expect(JSON.parse(JSON.stringify(back))).toEqual(before);
    // the source document was not modified by saving
    expect(JSON.parse(JSON.stringify(doc))).toEqual(before);
  });
  it('keeps closed comps (their strokes stay inline) and comp layers through a package', async () => {
    const { DocStore } = await import('../core');
    const { addClip, newComp, findComp } = await import('../core/comps');
    const doc = testDoc();
    const store = new DocStore(doc);
    const nc = newComp({ name: 'Inner' });
    store.execute(nc);
    const inner = findComp(doc, nc.result!.id)!;
    const s = JSON.parse(JSON.stringify(doc.strokes[0])) as Stroke;
    s.id = 'kInnerStroke1';
    inner.strokes!.push(s);
    inner.layers![0].drawings[0].strokes.push(s.id);
    store.execute(addClip({ comp: inner.id, start: 3 }));
    const before = JSON.parse(JSON.stringify(doc));
    const back = readPdraw(writePdraw(doc));
    expect(JSON.parse(JSON.stringify(back))).toEqual(before);
  });
  it('is stable over a second save and works as a folder tree', () => {
    const once = readPdraw(writePdraw(testDoc()));
    const twice = packageToDocument(documentToPackage(once));
    expect(twice).toEqual(once);
  });
  it('rejects a package without project.json and invalid documents', () => {
    expect(() => packageToDocument(new Map())).toThrow(/project.json/);
    const files = documentToPackage(testDoc());
    const pj = JSON.parse(new TextDecoder().decode(files.get('project.json')));
    pj.settings.fps = 'fast';
    files.set('project.json', new TextEncoder().encode(JSON.stringify(pj)));
    expect(() => packageToDocument(files)).toThrow(/settings\/fps/);
  });
  it('runs migrations on load', () => {
    const files = documentToPackage(testDoc());
    const pj = JSON.parse(new TextDecoder().decode(files.get('project.json')));
    pj.version = '0.9';
    files.set('project.json', new TextEncoder().encode(JSON.stringify(pj)));
    MIGRATIONS.push({ from: '0.9', to: FORMAT_VERSION, run: (d) => ({ ...d, migrated: true }) });
    try {
      const doc = packageToDocument(files);
      expect(doc.version).toBe(FORMAT_VERSION);
      expect((doc as Record<string, unknown>).migrated).toBe(true);
    } finally {
      MIGRATIONS.pop();
    }
  });
});

describe('shape keys in files', () => {
  const withShapeKeys = () => {
    const doc = testDoc();
    const line = (y: number) => [-100, y, 0, -100, y, 0, -50, y, 0, 100, y, 0, 50, y, 0, 100, y, 0];
    doc.tracks.push({
      id: 'trS', target: 'k1', path: 'shape', post: 'hold',
      keys: [
        { id: 'sk1', t: 0, v: 0, shape: { curve: { type: 'bezier', closed: false, count: 2, points: line(0.1) }, channels: { width: { keys: [[0, 3], [1, 9]] } }, color: [1, 0, 0, 1], futureShapeField: 'kept' } },
        { id: 'sk2', t: 12, v: 0, out: 'stepped', in: 'free', inSlope: 1.5, timing: { keys: [[0, 0], [1, 1]] }, shape: { curve: { type: 'bezier', closed: false, count: 2, points: line(40.25) }, pins: [1] }, futureKeyField: 7 },
      ],
    } as unknown as PDDocument['tracks'][number]);
    return doc;
  };
  it('round-trip a .pdraw package exactly (unknown fields in keys and shapes kept)', () => {
    const doc = withShapeKeys();
    const before = JSON.parse(JSON.stringify(doc));
    const back = readPdraw(writePdraw(doc));
    expect(JSON.parse(JSON.stringify(back))).toEqual(before);
    expect(JSON.parse(JSON.stringify(doc))).toEqual(before);
  });
  it('validate against the schema; a shape without a curve is reported', () => {
    const doc = withShapeKeys();
    expect(validateSchema(doc)).toEqual([]);
    const bad = JSON.parse(JSON.stringify(doc));
    delete bad.tracks[0].keys[0].shape.curve;
    expect(validateSchema(bad).map((e) => e.path)).toContain('/tracks/0/keys/0/shape');
  });
});

describe('schema validation', () => {
  it('accepts a fresh and a populated document', () => {
    expect(validateSchema(createDocument())).toEqual([]);
    expect(validateSchema(testDoc())).toEqual([]);
  });
  it('reports paths of problems', () => {
    const d = testDoc() as unknown as Record<string, unknown>;
    (d.strokes as Record<string, unknown>[])[0].curve = { type: 'spline', points: 'x' };
    delete d.layers;
    const errs = validateSchema(d).map((e) => `${e.path} ${e.message}`);
    expect(errs).toEqual(expect.arrayContaining(['/ missing required "layers"']));
    expect(errs.some((e) => e.startsWith('/strokes/0/curve/type'))).toBe(true);
    expect(errs.some((e) => e.startsWith('/strokes/0/curve/points'))).toBe(true);
  });
});

describe('SVG', () => {
  it('exports a known stroke as an outline through the default camera', () => {
    const svg = documentToSvg(testDoc(), { frame: 0 });
    expect(svg).toContain('viewBox="0 0 400 200"');
    const d = /<path id="k1" d="([^"]+)"/.exec(svg)![1];
    const nums = d.match(/-?\d+(\.\d+)?/g)!.map(Number);
    const xs = nums.filter((_, i) => i % 2 === 0), ys = nums.filter((_, i) => i % 2 === 1);
    // 1 unit = 1 frame px on the home plane: x 100..300, y 100 +- 5 (width 10)
    expect(Math.min(...xs)).toBeCloseTo(100, 0);
    expect(Math.max(...xs)).toBeCloseTo(300, 0);
    expect(Math.min(...ys)).toBeCloseTo(95, 0);
    expect(Math.max(...ys)).toBeCloseTo(105, 0);
    expect(svg).toContain('fill="#4080bf"');
  });
  it('parses path data and imports strokes', () => {
    const p = parsePathData('M10 10 l 10 0 h5 v5 C 30 30 40 30 50 20 s 10 -10 20 0 Q 80 0 90 10 t 10 0 A 5 5 0 0 1 110 10 z');
    expect(p).toHaveLength(1);
    expect(p[0].closed).toBe(true);
    expect(p[0].segs.at(-1)![2]).toEqual([10, 10]);
    const strokes = svgToStrokes('<svg viewBox="0 0 100 100"><path d="M0 0 L100 100" stroke="#ff0000" stroke-width="3"/><polygon points="0,0 10,0 10,10"/></svg>', { surface: 's', look: 'l' });
    expect(strokes).toHaveLength(2);
    expect(strokes[0].curve.points.slice(0, 3)).toEqual([-50, 50, 0]);
    expect(strokes[0].curve.points.slice(9, 12)).toEqual([50, -50, 0]);
    expect(strokes[0].color).toEqual([1, 0, 0, 1]);
    expect(strokes[0].channels.width.keys[0][1]).toBe(3);
    expect(strokes[1].curve.closed).toBe(true);
    expect(strokes[1].curve.count).toBe(3);
  });
});

describe('polylines, USD, presets', () => {
  it('bakes polylines with all channels', () => {
    const frames = bakedPolylines(testDoc(), [0, 1]);
    expect(frames).toHaveLength(2);
    const s = frames[0].strokes[0];
    expect(s.samples.length).toBeGreaterThan(8);
    expect(s.samples[0][8]).toBeCloseTo(10); // width column
    const csv = polylinesToCsv(frames);
    expect(csv.split('\n')[0]).toMatch(/^frame,stroke,layer,index,u,s,x,y,z,wx,wy,wz,width/);
  });
  it('writes usda BasisCurves with cameras', () => {
    const usda = documentToUsda(testDoc());
    expect(usda.startsWith('#usda 1.0')).toBe(true);
    expect(usda).toContain('def BasisCurves "stroke_k1"');
    expect(usda).toContain('int[] curveVertexCounts = [4]');
    expect(usda).toContain('def Camera');
    expect(usda).toContain('uniform token basis = "bezier"');
  });
  it('round-trips a Look preset with its curves', () => {
    const doc = testDoc();
    const look = doc.looks[0];
    const text = presetToJson('look', look, doc);
    const p = parsePreset(text);
    expect(p.kind).toBe('look');
    expect(p.data).toEqual(JSON.parse(JSON.stringify(look)));
    expect(p.curves.length).toBeGreaterThan(0);
  });
});
