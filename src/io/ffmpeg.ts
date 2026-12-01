/**
 * ffmpeg command builder, ported from Forge (forge_server/video.py build_command + QUALITY), but
 * returning an argv ARRAY (never a shell string): the helper runs it with spawn(shell: false).
 *
 * Self-contained on purpose (no imports, erasable TypeScript only): the local helper
 * (server/helper.mjs) imports this file directly with Node's type stripping, so the browser and the
 * helper build exactly the same command.
 *
 * Colour: PNG frames are sRGB; players assume BT.709, so RGB->YUV uses the BT.709 matrix and the
 * stream is tagged BT.709 (without it ffmpeg converts with BT.601 and colours shift).
 * 4:2:0 needs even dimensions, so odd sizes are padded by a pixel.
 */

export type VideoCodec = 'h264' | 'h265' | 'prores' | 'prores4444';
export type VideoQuality = 'draft' | 'standard' | 'high' | 'max';

/** libx264 / libx265 effort and constant quality per preset (lower CRF = better). From Forge. */
export const QUALITY: Record<VideoQuality, { preset: string; crf264: number; crf265: number }> = {
  draft: { preset: 'veryfast', crf264: 23, crf265: 26 },
  standard: { preset: 'medium', crf264: 18, crf265: 21 },
  high: { preset: 'slow', crf264: 14, crf265: 16 },
  max: { preset: 'slower', crf264: 9, crf265: 10 },
};

export const VIDEO_CODECS: { id: VideoCodec; label: string; ext: string; alpha: boolean }[] = [
  { id: 'h264', label: 'H.264 (libx264)', ext: 'mp4', alpha: false },
  { id: 'h265', label: 'H.265 10-bit (hvc1)', ext: 'mp4', alpha: false },
  { id: 'prores', label: 'ProRes 422 HQ', ext: 'mov', alpha: false },
  { id: 'prores4444', label: 'ProRes 4444 + alpha', ext: 'mov', alpha: true },
];

export interface FfmpegOptions {
  /** Input pattern, e.g. "renders/shot/shot_cam_beauty.%05d.png". */
  framesIn: string;
  /** First frame number in the pattern. */
  start: number;
  fps: number;
  out: string;
  quality?: VideoQuality;
  codec?: VideoCodec;
  /** '444' keeps full chroma for h264/h265. */
  chroma?: '420' | '444';
  audioIn?: string | null;
  /** ffmpeg executable name or path. */
  ffmpeg?: string;
}

export function videoExtension(codec: VideoCodec): string {
  return codec === 'prores' || codec === 'prores4444' ? 'mov' : 'mp4';
}

/** argv[0] is the executable. */
export function buildFfmpegArgs(o: FfmpegOptions): string[] {
  const quality: VideoQuality = o.quality && o.quality in QUALITY ? o.quality : 'high';
  const q = QUALITY[quality];
  const codec: VideoCodec = o.codec && ['h264', 'h265', 'prores', 'prores4444'].includes(o.codec) ? o.codec : 'h264';
  const full = o.chroma === '444';
  const fps = Number.isFinite(o.fps) && o.fps > 0 ? o.fps : 24;
  const tags = ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709'];
  const conv = 'scale=out_color_matrix=bt709:out_range=tv';
  const args: string[] = [o.ffmpeg ?? 'ffmpeg', '-y', '-framerate', String(fps), '-start_number', String(Math.max(0, Math.floor(o.start))), '-i', o.framesIn];
  if (o.audioIn) args.push('-i', o.audioIn);

  let acodec: string[];
  if (codec === 'h264' || codec === 'h265') {
    let pix: string;
    if (codec === 'h264') {
      pix = full ? 'yuv444p' : 'yuv420p';
      args.push('-c:v', 'libx264', '-preset', q.preset, '-crf', String(q.crf264));
      // spend bits on dark gradients (less banding)
      if (quality === 'high' || quality === 'max') args.push('-x264-params', 'aq-mode=3');
      if (full) args.push('-profile:v', 'high444');
    } else {
      pix = full ? 'yuv444p10le' : 'yuv420p10le';
      args.push('-c:v', 'libx265', '-preset', q.preset, '-crf', String(q.crf265), '-tag:v', 'hvc1');
    }
    const pad = full ? '' : 'pad=ceil(iw/2)*2:ceil(ih/2)*2,';
    args.push('-vf', `${pad}${conv},format=${pix}`, ...tags, '-movflags', '+faststart');
    acodec = ['-c:a', 'aac', '-b:a', '320k'];
  } else {
    if (codec === 'prores4444') {
      // the only one that keeps alpha
      args.push('-c:v', 'prores_ks', '-profile:v', '4', '-qscale:v', '4');
      args.push('-vendor', 'apl0', '-vf', `${conv},format=yuva444p10le`, ...tags);
    } else {
      args.push('-c:v', 'prores_ks', '-profile:v', '3');
      args.push('-vendor', 'apl0', '-vf', `${conv},format=yuv422p10le`, ...tags);
    }
    acodec = ['-c:a', 'pcm_s16le'];
  }
  if (o.audioIn) args.push('-map', '0:v:0', '-map', '1:a:0', ...acodec, '-shortest');
  args.push(o.out);
  return args;
}

/** For display only (copy to a terminal); quotes arguments with spaces. Never executed. */
export function argsToDisplay(args: string[]): string {
  return args.map((a) => (/[\s"]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a)).join(' ');
}
