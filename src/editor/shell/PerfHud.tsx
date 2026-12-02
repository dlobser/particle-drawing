/**
 * Performance readout in the status strip: GPU adapter, GPU frame time (timestamp queries when the
 * device has them), live dots and the automatic image cache counters (engine/tilecache). Clicking
 * the cache readout toggles the debug tint (cached strokes green, live strokes red).
 */
import { useEditor } from '../state/editorStore';
import { getEngine, requestRender } from '../state/session';

export function PerfHud() {
  useEditor((s) => s.status);
  const e = getEngine();
  if (!e) return null;
  const s = e.stats;
  const c = s.cache;
  const gpu = e.adapterName ?? '';
  const short = gpu.replace(/\s*\(.*\)$/, '');
  return (
    <>
      <span title={`WebGPU adapter: ${gpu}\nIf this is the integrated GPU on a machine with a discrete one, see Help > About.`}>GPU {short}</span>
      {c ? (
        <span
          style={{ cursor: 'pointer' }}
          title={
            'Automatic image cache: strokes that are not changing are drawn from cached images, changing ones live.\n' +
            `Cached strokes ${c.cachedStrokes} · live strokes ${c.liveStrokes} · live dots ${s.dots.toLocaleString()}\n` +
            `Hits ${c.hits} · rendered ${c.rendered} · incremental ${c.incremental} · invalidations ${c.invalidations} · images ${c.images} (${Math.round(c.bytes / 1048576)} MB)\n` +
            'Click: tint cached (green) vs live (red).'
          }
          onClick={() => {
            const eng = getEngine();
            if (eng?.setCacheDebug) eng.setCacheDebug(!eng.cacheDebug);
            requestRender();
          }}
        >
          Cache {c.cachedStrokes}/{c.cachedStrokes + c.liveStrokes}
          {c.rendered ? ` +${c.rendered}` : ''}
          {e.cacheDebug ? ' (tint)' : ''}
        </span>
      ) : null}
    </>
  );
}
