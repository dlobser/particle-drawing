/**
 * Output file naming templates (spec "export": `{project}_{camera}_{pass}.{frame:05}.png`).
 *
 *   formatName('{project}_{camera}_{pass}.{frame:05}.{ext}', { project: 'shot', camera: 'Cam', pass: 'beauty', frame: 7, ext: 'png' })
 *   -> 'shot_Cam_beauty.00007.png'
 *
 * Tokens: {name} or {name:0N} (zero-padded integer). Unknown tokens are left as written. Every
 * substituted value is made filename-safe; the template text itself is kept (it may hold '/' to
 * make sub-folders, which the sinks validate).
 */

export const DEFAULT_NAME_TEMPLATE = '{project}_{camera}_{pass}.{frame:05}.{ext}';

export type NameVars = Record<string, string | number | undefined>;

/** Replace characters that are unsafe in file names on Windows, macOS or Linux. */
export function safeFilePart(s: string): string {
  const out = String(s)
    .replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_')
    .replace(/\s+/g, '_')
    .replace(/^\.+/, '')
    .slice(0, 120);
  return out || '_';
}

export function formatName(template: string, vars: NameVars): string {
  return template.replace(/\{([a-zA-Z_][\w]*)(?::(0?)(\d+))?\}/g, (whole, key: string, zero: string, width: string) => {
    const v = vars[key];
    if (v === undefined) return whole;
    if (width) {
      const n = typeof v === 'number' ? v : Number(v);
      if (Number.isFinite(n)) {
        const neg = n < 0;
        const body = String(Math.abs(Math.round(n))).padStart(Number(width), zero === '0' ? '0' : ' ');
        return (neg ? '-' : '') + body;
      }
    }
    return safeFilePart(String(v));
  });
}

/** Turn a template into an ffmpeg input pattern (`%05d` for the frame token). */
export function ffmpegPattern(template: string, vars: NameVars): string {
  const marker = '\u0001FRAME\u0001';
  const withMarker = template.replace(/\{frame(?::0?(\d+))?\}/, (_w, width: string) => `${marker}${width ?? ''}${marker}`);
  const named = formatName(withMarker, vars);
  return named.replace(new RegExp(`${marker}(\\d*)${marker}`), (_w, width: string) => (width ? `%0${width}d` : '%d'));
}

/** Validate a relative output path: no absolute paths, no '..', no empty segments. */
export function isSafeRelativePath(p: string): boolean {
  if (!p || p.length > 400) return false;
  if (/^[a-zA-Z]:/.test(p) || p.startsWith('/') || p.startsWith('\\')) return false;
  const parts = p.split(/[\\/]/);
  return parts.every((s) => s.length > 0 && s !== '.' && s !== '..' && !/[:*?"<>|\x00-\x1f]/.test(s));
}

/** "shot" -> "shot_v002"; "shot_v002" -> "shot_v003" (Save As New Version). */
export function nextVersionName(base: string): string {
  const m = /^(.*?)([_-]?)v(\d+)$/i.exec(base);
  if (m) {
    const n = Number(m[3]) + 1;
    return `${m[1]}${m[2] || '_'}v${String(n).padStart(Math.max(3, m[3].length), '0')}`;
  }
  return `${base}_v002`;
}

/** Split "dir/name.pdraw.json" into base name and full extension (known project extensions first). */
export function splitProjectName(fileName: string): { base: string; ext: string } {
  const name = fileName.split(/[\\/]/).pop() ?? fileName;
  for (const ext of ['.pdraw.json', '.pdraw', '.json']) {
    if (name.toLowerCase().endsWith(ext)) return { base: name.slice(0, -ext.length), ext };
  }
  const dot = name.lastIndexOf('.');
  return dot > 0 ? { base: name.slice(0, dot), ext: name.slice(dot) } : { base: name, ext: '' };
}
