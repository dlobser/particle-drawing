/**
 * In-browser video (no helper): WebCodecs VideoEncoder (H.264, else VP9 / AV1) muxed into MP4 with
 * mp4-muxer; audio from the audio layers encoded with AudioEncoder (AAC, else Opus). Ported from
 * Forge's web/graph/js/videoexport.js. Odd sizes are padded to even (4:2:0), the padding is black.
 */
import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import type { MixedAudio } from './audio';

export const canEncodeVideo = () => typeof VideoEncoder === 'function' && typeof VideoFrame === 'function';

const even = (n: number) => n + (n & 1);

/** H.264 first (plays everywhere); level chosen from the macroblock count. From Forge. */
async function pickCodec(width: number, height: number, fps: number, bitrate: number) {
  const mbs = Math.ceil(width / 16) * Math.ceil(height / 16);
  const px = width * height;
  const avc = mbs <= 8192 ? '28' : mbs <= 22080 ? '32' : mbs <= 36864 ? '33' : '3C';
  const vp9 = px <= 2228224 ? '40' : px <= 8912896 ? '51' : '61';
  const av1 = px <= 2228224 ? '08' : px <= 8912896 ? '13' : '16';
  const candidates: ['avc' | 'vp9' | 'av1', string][] = [
    ['avc', 'avc1.6400' + avc],
    ['avc', 'avc1.4D00' + avc],
    ['avc', 'avc1.42E0' + avc],
    ['avc', 'avc1.4200' + avc],
    ['vp9', 'vp09.00.' + vp9 + '.08'],
    ['av1', 'av01.0.' + av1 + 'M.08'],
  ];
  for (const [muxer, codec] of candidates) {
    const config: VideoEncoderConfig = { codec, width, height, bitrate, framerate: fps };
    if (muxer === 'avc') config.avc = { format: 'avc' };
    try {
      const r = await VideoEncoder.isConfigSupported(config);
      if (r.supported) return { muxer, config };
    } catch {
      /* malformed for this browser: try the next */
    }
  }
  return null;
}

async function pickAudio(sampleRate: number, channels: number): Promise<{ muxer: 'aac' | 'opus'; config: AudioEncoderConfig } | null> {
  if (typeof AudioEncoder !== 'function') return null;
  const tries: ['aac' | 'opus', AudioEncoderConfig][] = [
    ['aac', { codec: 'mp4a.40.2', sampleRate, numberOfChannels: channels, bitrate: 192_000 }],
    ['opus', { codec: 'opus', sampleRate, numberOfChannels: channels, bitrate: 160_000 }],
  ];
  for (const [muxer, config] of tries) {
    try {
      if ((await AudioEncoder.isConfigSupported(config)).supported) return { muxer, config };
    } catch {
      /* next */
    }
  }
  return null;
}

export class WebCodecsVideo {
  private muxer!: Muxer<ArrayBufferTarget>;
  private encoder!: VideoEncoder;
  private error: unknown = null;
  private w = 0;
  private h = 0;
  codec = '';
  audioCodec = '';
  private count = 0;

  constructor(readonly width: number, readonly height: number, readonly fps: number) {}

  async begin(audio: MixedAudio | null) {
    if (!canEncodeVideo()) throw new Error('This browser cannot encode video (no WebCodecs). Use Chrome or Edge, or render frames.');
    this.w = even(this.width);
    this.h = even(this.height);
    const bitrate = Math.min(60e6, Math.max(2e6, Math.round(this.w * this.h * this.fps * 0.2)));
    const pick = await pickCodec(this.w, this.h, this.fps, bitrate);
    if (!pick) throw new Error(`No video encoder for ${this.w}×${this.h} in this browser; try a smaller size, or render frames`);
    const ap = audio ? await pickAudio(audio.sampleRate, audio.channels.length) : null;
    this.muxer = new Muxer({
      target: new ArrayBufferTarget(),
      video: { codec: pick.muxer, width: this.w, height: this.h, frameRate: this.fps },
      ...(ap && audio ? { audio: { codec: ap.muxer, sampleRate: audio.sampleRate, numberOfChannels: audio.channels.length } } : {}),
      fastStart: 'in-memory',
      firstTimestampBehavior: 'offset',
    });
    this.encoder = new VideoEncoder({
      output: (chunk, meta) => this.muxer.addVideoChunk(chunk, meta),
      error: (e) => (this.error = e),
    });
    this.encoder.configure(pick.config);
    this.codec = pick.config.codec;
    if (ap && audio) {
      this.audioCodec = ap.config.codec;
      await this.encodeAudio(audio, ap.config);
    }
  }

  private async encodeAudio(a: MixedAudio, config: AudioEncoderConfig) {
    let err: unknown = null;
    const enc = new AudioEncoder({ output: (chunk, meta) => this.muxer.addAudioChunk(chunk, meta), error: (e) => (err = e) });
    enc.configure(config);
    const block = 4096;
    const n = a.channels[0].length;
    for (let i = 0; i < n; i += block) {
      const len = Math.min(block, n - i);
      const planar = new Float32Array(len * a.channels.length);
      a.channels.forEach((c, ci) => planar.set(c.subarray(i, i + len), ci * len));
      const data = new AudioData({ format: 'f32-planar', sampleRate: a.sampleRate, numberOfFrames: len, numberOfChannels: a.channels.length, timestamp: Math.round((i / a.sampleRate) * 1e6), data: planar });
      enc.encode(data);
      data.close();
    }
    await enc.flush();
    enc.close();
    if (err) throw err;
  }

  /** Add one frame of straight RGBA8 pixels (opaque; composite before calling). */
  async add(rgba: Uint8Array, index: number) {
    if (this.error) throw this.error;
    let buf = rgba;
    if (this.w !== this.width || this.h !== this.height) {
      buf = new Uint8Array(this.w * this.h * 4);
      for (let y = 0; y < this.height; y++) buf.set(rgba.subarray(y * this.width * 4, (y + 1) * this.width * 4), y * this.w * 4);
      for (let i = 3; i < buf.length; i += 4) buf[i] = 255;
    }
    const us = 1e6 / this.fps;
    const frame = new VideoFrame(buf, { format: 'RGBA', codedWidth: this.w, codedHeight: this.h, timestamp: Math.round(index * us), duration: Math.round(us) });
    this.encoder.encode(frame, { keyFrame: this.count % Math.max(1, Math.round(this.fps * 2)) === 0 });
    frame.close();
    this.count++;
    // do not let rendering outrun the encoder
    while (this.encoder.encodeQueueSize > 4 && !this.error) await new Promise((r) => setTimeout(r, 10));
  }

  async finish(): Promise<Blob> {
    await this.encoder.flush();
    if (this.error) throw this.error;
    this.encoder.close();
    this.muxer.finalize();
    return new Blob([this.muxer.target.buffer], { type: 'video/mp4' });
  }

  abort() {
    try {
      if (this.encoder && this.encoder.state !== 'closed') this.encoder.close();
    } catch {
      /* ignore */
    }
  }
}
