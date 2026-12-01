/**
 * Colour handling for final renders. The engine draws premultiplied colour into an 8-bit target whose
 * values are display (sRGB) encoded. Every sample (accumulation pass, motion-blur sub-frame,
 * supersample) is decoded to LINEAR light, averaged as premultiplied linear colour in float32, and
 * only the final average is encoded back to sRGB. 16-bit PNG output keeps the extra precision that
 * averaging many samples produces.
 */

export const srgbToLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
export const linearToSrgb = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);

const DECODE8 = new Float32Array(256);
for (let i = 0; i < 256; i++) DECODE8[i] = srgbToLinear(i / 255);
const ENC_N = 8192;
const ENCODE = new Float32Array(ENC_N + 1);
for (let i = 0; i <= ENC_N; i++) ENCODE[i] = linearToSrgb(i / ENC_N);
/** Linear -> sRGB with a fine table (+ linear interpolation): accurate to well under 1/65535 above the toe. */
function encode(v: number): number {
  if (v <= 0) return 0;
  if (v >= 1) return 1;
  if (v < 0.0031308) return v * 12.92;
  const x = v * ENC_N;
  const i = Math.floor(x);
  return ENCODE[i] + (ENCODE[i + 1] - ENCODE[i]) * (x - i);
}

/** Float32 accumulation buffer of premultiplied linear RGBA at output resolution. */
export class Accumulator {
  readonly data: Float32Array;
  weight = 0;
  constructor(readonly width: number, readonly height: number) {
    this.data = new Float32Array(width * height * 4);
  }

  /**
   * Add one rendered tile. `src` holds premultiplied 8-bit sRGB pixels of size sw x sh (row stride
   * `rowBytes`), `bgra` when the texture format is BGRA. The tile covers output pixels
   * [ox, ox + sw/ss) x [oy, oy + sh/ss); each output pixel averages ss x ss source pixels.
   */
  addTile(src: Uint8Array, sw: number, sh: number, rowBytes: number, bgra: boolean, ox: number, oy: number, ss: number) {
    const ri = bgra ? 2 : 0, bi = bgra ? 0 : 2;
    const ow = Math.floor(sw / ss), oh = Math.floor(sh / ss);
    const inv = 1 / (ss * ss);
    const d = this.data;
    for (let y = 0; y < oh; y++) {
      const ty = oy + y;
      if (ty >= this.height) break;
      for (let x = 0; x < ow; x++) {
        const tx = ox + x;
        if (tx >= this.width) break;
        let r = 0, g = 0, b = 0, a = 0;
        for (let sy = 0; sy < ss; sy++) {
          let o = (y * ss + sy) * rowBytes + x * ss * 4;
          for (let sx = 0; sx < ss; sx++, o += 4) {
            const A = src[o + 3];
            if (A === 0) continue;
            const al = A / 255;
            // un-premultiply in display space, decode to linear, premultiply again
            const k = 255 / A;
            r += DECODE8[Math.min(255, Math.round(src[o + ri] * k))] * al;
            g += DECODE8[Math.min(255, Math.round(src[o + 1] * k))] * al;
            b += DECODE8[Math.min(255, Math.round(src[o + bi] * k))] * al;
            a += al;
          }
        }
        const p = (ty * this.width + tx) * 4;
        d[p] += r * inv;
        d[p + 1] += g * inv;
        d[p + 2] += b * inv;
        d[p + 3] += a * inv;
      }
    }
  }

  /** Call once per complete sample (all tiles of one render). */
  endSample() {
    this.weight++;
  }

  /** Average as straight or premultiplied sRGB, 8 or 16 bit, optionally composited over a colour. */
  output(opts: { bits: 8 | 16; alpha: 'straight' | 'premultiplied'; over?: readonly number[] | null }): Uint8Array | Uint16Array {
    const n = this.width * this.height;
    const max = opts.bits === 16 ? 65535 : 255;
    const out = opts.bits === 16 ? new Uint16Array(n * 4) : new Uint8ClampedArray(n * 4);
    const w = this.weight > 0 ? 1 / this.weight : 0;
    const bg = opts.over ? [srgbToLinear(opts.over[0]), srgbToLinear(opts.over[1]), srgbToLinear(opts.over[2])] : null;
    const d = this.data;
    for (let i = 0; i < n * 4; i += 4) {
      let r = d[i] * w, g = d[i + 1] * w, b = d[i + 2] * w, a = Math.min(1, d[i + 3] * w);
      if (bg) {
        r += bg[0] * (1 - a);
        g += bg[1] * (1 - a);
        b += bg[2] * (1 - a);
        a = 1;
      }
      if (a <= 0) {
        out[i] = out[i + 1] = out[i + 2] = out[i + 3] = 0;
        continue;
      }
      // straight linear -> sRGB
      const sr = encode(r / a), sg = encode(g / a), sb = encode(b / a);
      const m = opts.alpha === 'premultiplied' ? a : 1;
      out[i] = Math.round(sr * m * max);
      out[i + 1] = Math.round(sg * m * max);
      out[i + 2] = Math.round(sb * m * max);
      out[i + 3] = Math.round(a * max);
    }
    return out instanceof Uint16Array ? out : new Uint8Array(out.buffer);
  }

  /** Alpha matte: alpha as grey, opaque. */
  alphaMatte(bits: 8 | 16): Uint8Array | Uint16Array {
    const n = this.width * this.height;
    const max = bits === 16 ? 65535 : 255;
    const out = bits === 16 ? new Uint16Array(n * 4) : new Uint8Array(n * 4);
    const w = this.weight > 0 ? 1 / this.weight : 0;
    for (let i = 0; i < n; i++) {
      const a = Math.round(Math.min(1, this.data[i * 4 + 3] * w) * max);
      out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = a;
      out[i * 4 + 3] = max;
    }
    return out;
  }
}

/** Mean alpha of 8-bit RGBA (for checks). */
export function alphaStats(rgba: Uint8Array): { min: number; max: number; mean: number } {
  let min = 255, max = 0, sum = 0;
  for (let i = 3; i < rgba.length; i += 4) {
    const a = rgba[i];
    if (a < min) min = a;
    if (a > max) max = a;
    sum += a;
  }
  return { min, max, mean: sum / Math.max(1, rgba.length / 4) };
}
