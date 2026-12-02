#!/usr/bin/env node
/**
 * Particle Drawing local helper: `npm run helper [-- --root <project folder> --port 7878 --ffmpeg <path>]`
 *
 * A tiny dependency-free Node server (Node >= 22.6 for TypeScript type stripping; it imports the
 * browser's ffmpeg command builder from src/io/ffmpeg.ts so both build the same argv).
 *
 * Safety:
 *   - listens on 127.0.0.1 only; rejects requests whose Host header is not loopback (DNS rebinding);
 *     CORS only for http(s)://localhost|127.0.0.1|[::1] origins
 *   - every write stays inside the configured root (default: the current directory); names are
 *     validated segment by segment (no '..', no absolute paths, no drive letters, no control chars)
 *   - ffmpeg runs with spawn(argv array, shell: false); nothing is ever passed through a shell
 *
 * Routes (all JSON unless noted):
 *   GET  /api/health                         { ok, name, version, root, ffmpeg, ffmpegVersion }
 *   POST /api/frames?job=<name>&file=<rel>   body = bytes; writes <root>/renders/<job>/<rel>
 *   POST /api/video  { job, pattern, start, fps, codec, quality, chroma?, audio?, out }
 *                                            runs ffmpeg in <root>/renders/<job>/ -> { ok, out, command, log }
 *   GET  /api/project?path=<rel>             project file bytes (.pdraw, .pdraw.json, .json, .pdpreset.json)
 *   PUT  /api/project?path=<rel>             body = bytes; writes it (atomic rename)
 *   GET  /api/projects                       { files: [...] } project files under root (depth 3)
 *   GET  /api/brushes                        { files: [...] } brush library files in <root>/brushes (*.pdbrush)
 *   GET|PUT|DELETE /api/brush?name=<file>    one brush preset; a single safe segment ending in .pdbrush
 *
 * Pointing the app at another server (e.g. Forge): set localStorage['pd.helperUrl'] in the browser to
 * that server's base URL. It must implement the routes above; for Forge that means a small route
 * module mapping /api/frames to video.save_frame-style writes and /api/video to build_command.
 */
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdir, readdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { argsToDisplay, buildFfmpegArgs } from '../src/io/ffmpeg.ts';

const VERSION = '0.1.0';
const argv = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
};
const PORT = Number(opt('port', process.env.PD_HELPER_PORT ?? 7878));
const ROOT = path.resolve(opt('root', process.env.PD_HELPER_ROOT ?? process.cwd()));
const FFMPEG_OPT = opt('ffmpeg', process.env.PD_FFMPEG ?? 'ffmpeg');
const MAX_BODY = 1024 * 1024 * 1024; // 1 GB
const PROJECT_EXT = ['.pdraw', '.pdraw.json', '.json', '.pdpreset.json'];
const BRUSH_EXT = '.pdbrush';

if (!existsSync(ROOT) || !statSync(ROOT).isDirectory()) {
  console.error(`[helper] root folder does not exist: ${ROOT}`);
  process.exit(1);
}

function findFfmpeg() {
  try {
    const r = spawnSync(FFMPEG_OPT, ['-hide_banner', '-version'], { shell: false, encoding: 'utf8', timeout: 10000, windowsHide: true });
    if (r.status === 0) return { path: FFMPEG_OPT, version: (r.stdout.split('\n')[0] ?? '').trim() };
  } catch {
    /* not found */
  }
  return null;
}
const ffmpeg = findFfmpeg();

// ---------------------------------------------------------------------------------------------
// validation

const SEGMENT = /^[A-Za-z0-9 _.,()+=@#&'-]{1,160}$/;
const isSafeSegment = (s) => SEGMENT.test(s) && s !== '.' && s !== '..' && !s.startsWith('.') && !s.endsWith('.') && !s.endsWith(' ');
/** Validate a relative path made of safe segments ('/' or '\' separated). */
function safeRel(rel) {
  if (typeof rel !== 'string' || !rel || rel.length > 500) return null;
  const parts = rel.split(/[\\/]/);
  if (!parts.every(isSafeSegment)) return null;
  return parts;
}
/** Resolve inside a base folder or throw. */
function inside(base, parts) {
  const full = path.resolve(base, ...parts);
  const rel = path.relative(base, full);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) throw httpError(400, 'Path escapes the allowed folder');
  return full;
}
const httpError = (status, message) => Object.assign(new Error(message), { status });
const jobDir = (job) => {
  if (typeof job !== 'string' || !isSafeSegment(job)) throw httpError(400, 'Invalid job name');
  return inside(path.join(ROOT, 'renders'), [job]);
};

// ---------------------------------------------------------------------------------------------
// http helpers

const LOOPBACK_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;
const LOOPBACK_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

function cors(req, res) {
  const origin = req.headers.origin;
  if (origin && LOOPBACK_ORIGIN.test(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
    res.setHeader('Access-Control-Max-Age', '600');
  }
}

function send(res, status, body) {
  const data = typeof body === 'string' || body instanceof Uint8Array ? body : JSON.stringify(body);
  if (!res.getHeader('Content-Type')) res.setHeader('Content-Type', typeof body === 'object' && !(body instanceof Uint8Array) ? 'application/json' : 'application/octet-stream');
  res.writeHead(status);
  res.end(data);
}

function readBody(req, limit = MAX_BODY) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(httpError(413, 'Body too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function writeAtomic(file, data) {
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
  await writeFile(tmp, data);
  await rename(tmp, file);
}

// ---------------------------------------------------------------------------------------------
// routes

const CODECS = ['h264', 'h265', 'prores', 'prores4444'];
const QUALITIES = ['draft', 'standard', 'high', 'max'];
const PATTERN = /^[A-Za-z0-9 _.,()+=@#&'-]*%0?\d*d[A-Za-z0-9 _.,()+=@#&'-]*$/;

function runFfmpeg(args, cwd) {
  return new Promise((resolve) => {
    const child = spawn(args[0], args.slice(1), { cwd, shell: false, windowsHide: true });
    let log = '';
    const keep = (d) => {
      log = (log + d.toString()).slice(-8000);
    };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    const timer = setTimeout(() => child.kill(), 30 * 60 * 1000);
    child.on('error', (e) => {
      clearTimeout(timer);
      resolve({ code: -1, log: `${log}\n${e.message}` });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, log });
    });
  });
}

async function handle(req, res) {
  const url = new URL(req.url ?? '/', `http://${req.headers.host}`);
  const route = `${req.method} ${url.pathname}`;

  if (route === 'GET /api/health') {
    return send(res, 200, { ok: true, name: 'particle-drawing-helper', version: VERSION, root: ROOT, ffmpeg: ffmpeg?.path ?? null, ffmpegVersion: ffmpeg?.version ?? null });
  }

  if (route === 'POST /api/frames') {
    const dir = jobDir(url.searchParams.get('job'));
    const parts = safeRel(url.searchParams.get('file'));
    if (!parts) throw httpError(400, 'Invalid file name');
    const file = inside(dir, parts);
    await writeAtomic(file, await readBody(req));
    return send(res, 200, { ok: true, file: path.relative(ROOT, file) });
  }

  if (route === 'POST /api/video') {
    const body = JSON.parse((await readBody(req, 1 << 20)).toString('utf8') || '{}');
    const dir = jobDir(body.job);
    if (!ffmpeg) return send(res, 503, { ok: false, out: '', command: '', log: 'ffmpeg was not found on PATH. Install ffmpeg or start the helper with --ffmpeg <path>.' });
    if (typeof body.pattern !== 'string' || !PATTERN.test(body.pattern)) throw httpError(400, 'Invalid frame pattern');
    const outParts = safeRel(body.out);
    if (!outParts || outParts.length !== 1) throw httpError(400, 'Invalid output name');
    if (!CODECS.includes(body.codec ?? 'h264')) throw httpError(400, 'Invalid codec');
    if (!QUALITIES.includes(body.quality ?? 'high')) throw httpError(400, 'Invalid quality');
    let audio = null;
    if (body.audio) {
      const ap = safeRel(body.audio);
      if (!ap || ap.length !== 1) throw httpError(400, 'Invalid audio name');
      audio = inside(dir, ap);
      if (!existsSync(audio)) audio = null;
    }
    const out = inside(dir, outParts);
    const args = buildFfmpegArgs({
      ffmpeg: ffmpeg.path,
      framesIn: inside(dir, [body.pattern]),
      start: Math.max(0, Math.floor(Number(body.start) || 0)),
      fps: Number(body.fps) > 0 && Number(body.fps) <= 240 ? Number(body.fps) : 24,
      out,
      codec: body.codec ?? 'h264',
      quality: body.quality ?? 'high',
      chroma: body.chroma === '444' ? '444' : '420',
      audioIn: audio,
    });
    const r = await runFfmpeg(args, dir);
    const ok = r.code === 0 && existsSync(out);
    return send(res, ok ? 200 : 500, { ok, out: path.relative(ROOT, out), command: argsToDisplay(args), log: r.log.slice(-4000) });
  }

  if (url.pathname === '/api/project' && (req.method === 'GET' || req.method === 'PUT')) {
    const parts = safeRel(url.searchParams.get('path'));
    if (!parts) throw httpError(400, 'Invalid project path');
    const lower = parts[parts.length - 1].toLowerCase();
    if (!PROJECT_EXT.some((e) => lower.endsWith(e))) throw httpError(400, `Project files must end with ${PROJECT_EXT.join(', ')}`);
    const file = inside(ROOT, parts);
    if (req.method === 'GET') {
      if (!existsSync(file)) throw httpError(404, 'No such project');
      return send(res, 200, new Uint8Array(await readFile(file)));
    }
    await writeAtomic(file, await readBody(req));
    return send(res, 200, { ok: true, path: path.relative(ROOT, file) });
  }

  if (route === 'GET /api/projects') {
    const files = [];
    const walk = async (dir, depth) => {
      if (depth > 3 || files.length > 500) return;
      for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
        if (e.name.startsWith('.') || e.name === 'node_modules' || e.name === 'renders') continue;
        const full = path.join(dir, e.name);
        if (e.isDirectory()) await walk(full, depth + 1);
        else if (PROJECT_EXT.some((x) => e.name.toLowerCase().endsWith(x)) && e.name !== 'package.json' && !e.name.endsWith('-lock.json') && !e.name.startsWith('tsconfig')) files.push(path.relative(ROOT, full).replace(/\\/g, '/'));
      }
    };
    await walk(ROOT, 0);
    return send(res, 200, { files });
  }

  // brush library (src/io/brushlib/helperMirror.ts): flat folder <root>/brushes, one .pdbrush per brush
  if (route === 'GET /api/brushes') {
    const dir = path.join(ROOT, 'brushes');
    const files = (await readdir(dir, { withFileTypes: true }).catch(() => []))
      .filter((e) => e.isFile() && isSafeSegment(e.name) && e.name.toLowerCase().endsWith(BRUSH_EXT))
      .map((e) => e.name);
    return send(res, 200, { files });
  }
  if (url.pathname === '/api/brush' && ['GET', 'PUT', 'DELETE'].includes(req.method ?? '')) {
    const parts = safeRel(url.searchParams.get('name'));
    if (!parts || parts.length !== 1 || !parts[0].toLowerCase().endsWith(BRUSH_EXT)) throw httpError(400, `Brush files are single names ending in ${BRUSH_EXT}`);
    const file = inside(path.join(ROOT, 'brushes'), parts);
    if (req.method === 'GET') {
      if (!existsSync(file)) throw httpError(404, 'No such brush');
      return send(res, 200, new Uint8Array(await readFile(file)));
    }
    if (req.method === 'DELETE') {
      if (!existsSync(file)) throw httpError(404, 'No such brush');
      await unlink(file);
      return send(res, 200, { ok: true });
    }
    await writeAtomic(file, await readBody(req, 64 * 1024 * 1024));
    return send(res, 200, { ok: true, name: parts[0] });
  }

  throw httpError(404, 'Not found');
}

const server = createServer(async (req, res) => {
  try {
    if (!LOOPBACK_HOST.test(req.headers.host ?? '')) return send(res, 403, { error: 'Host not allowed' });
    const origin = req.headers.origin;
    if (origin && !LOOPBACK_ORIGIN.test(origin)) return send(res, 403, { error: 'Origin not allowed' });
    cors(req, res);
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      return res.end();
    }
    await handle(req, res);
  } catch (e) {
    const status = e.status ?? 500;
    if (status >= 500) console.error('[helper]', e);
    send(res, status, { error: e.message ?? String(e) });
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[helper] Particle Drawing helper ${VERSION} on http://127.0.0.1:${PORT}`);
  console.log(`[helper] root: ${ROOT}  (renders go to ${path.join(ROOT, 'renders')})`);
  console.log(ffmpeg ? `[helper] ffmpeg: ${ffmpeg.version}` : '[helper] ffmpeg NOT found on PATH: frames can be written, video needs ffmpeg (or --ffmpeg <path>)');
});

const stop = () => server.close(() => process.exit(0));
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
