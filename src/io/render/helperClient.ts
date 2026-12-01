/**
 * Client for the local helper (server/helper.mjs, `npm run helper`). The helper listens on
 * 127.0.0.1 only. Its base URL is `localStorage['pd.helperUrl']` or http://127.0.0.1:7878.
 * Any server implementing the same routes (for example a Forge route added later) can be used by
 * changing that URL.
 */
import type { VideoCodec, VideoQuality } from '../ffmpeg';

export const DEFAULT_HELPER_URL = 'http://127.0.0.1:7878';

export interface HelperInfo {
  ok: boolean;
  name: string;
  version: string;
  root: string;
  ffmpeg: string | null;
  ffmpegVersion?: string;
}

export function helperUrl(): string {
  try {
    return (typeof localStorage !== 'undefined' && localStorage.getItem('pd.helperUrl')) || DEFAULT_HELPER_URL;
  } catch {
    return DEFAULT_HELPER_URL;
  }
}

export function setHelperUrl(url: string | null) {
  try {
    if (url) localStorage.setItem('pd.helperUrl', url);
    else localStorage.removeItem('pd.helperUrl');
  } catch {
    /* ignore */
  }
}

/** Health check with a short timeout; null when no helper answers. */
export async function probeHelper(timeoutMs = 600): Promise<HelperInfo | null> {
  if (typeof fetch === 'undefined') return null;
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(`${helperUrl()}/api/health`, { signal: ctl.signal });
    if (!r.ok) return null;
    const info = (await r.json()) as HelperInfo;
    return info?.ok ? info : null;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

async function check(r: Response): Promise<Response> {
  if (!r.ok) {
    let msg = `${r.status} ${r.statusText}`;
    try {
      const j = (await r.json()) as { error?: string };
      if (j.error) msg = j.error;
    } catch {
      /* not json */
    }
    throw new Error(`Helper: ${msg}`);
  }
  return r;
}

/** Write one file into <root>/renders/<job>/<file>. */
export async function helperWriteFrame(job: string, file: string, data: Blob | Uint8Array): Promise<void> {
  const q = new URLSearchParams({ job, file });
  await check(await fetch(`${helperUrl()}/api/frames?${q}`, { method: 'POST', body: data as BodyInit, headers: { 'Content-Type': 'application/octet-stream' } }));
}

export interface HelperVideoRequest {
  job: string;
  /** Frame name pattern relative to the job folder, e.g. "shot_cam_beauty.%05d.png". */
  pattern: string;
  start: number;
  fps: number;
  codec: VideoCodec;
  quality: VideoQuality;
  chroma?: '420' | '444';
  /** Name of a WAV already written into the job folder. */
  audio?: string | null;
  /** Output file name (in the job folder). */
  out: string;
}

export interface HelperVideoResult {
  ok: boolean;
  out: string;
  command: string;
  log: string;
}

export async function helperMakeVideo(req: HelperVideoRequest): Promise<HelperVideoResult> {
  const r = await fetch(`${helperUrl()}/api/video`, { method: 'POST', body: JSON.stringify(req), headers: { 'Content-Type': 'application/json' } });
  if (r.status === 503 || r.status === 500) return (await r.json()) as HelperVideoResult;
  await check(r);
  return (await r.json()) as HelperVideoResult;
}

export async function helperReadProject(path: string): Promise<Uint8Array> {
  const r = await check(await fetch(`${helperUrl()}/api/project?${new URLSearchParams({ path })}`));
  return new Uint8Array(await r.arrayBuffer());
}

export async function helperWriteProject(path: string, data: Blob | Uint8Array): Promise<void> {
  await check(await fetch(`${helperUrl()}/api/project?${new URLSearchParams({ path })}`, { method: 'PUT', body: data as BodyInit }));
}

export async function helperListProjects(): Promise<string[]> {
  const r = await check(await fetch(`${helperUrl()}/api/projects`));
  return ((await r.json()) as { files: string[] }).files;
}
