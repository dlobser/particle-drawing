/**
 * Second pane: a second canvas rendered by the same engine (one scene state). By default it looks
 * through the editor's orbit camera (Alt+LMB orbit, Alt+MMB (or MMB) pan, Alt+RMB / wheel dolly); its
 * header picker can make it look through the shot or any render camera instead (paneControl.paneLook).
 * Tools work here too: they get this pane's camera through their ToolContext.
 */
import { useEffect, useRef } from 'react';
import type { Engine } from '../../engine';
import type { EvaluatedScene } from '../../engine/evaluate';
import type { FrameView } from '../../engine/frameCamera';
import { worldToCanvas } from '../../engine/camera';
import { useEditor } from '../state/editorStore';
import { docStore, getEngine, requestRender } from '../state/session';
import { tools, type ToolContext } from '../tools';
import { drawPaneOverlay } from './overlay';
import { ensureLastFrame, setPaneRenderer } from './panes';
import { hitActiveSurface, maybeCreateFollowPage, navActive, navDown, navMove, navUp, navWheel, paneFrameView, paneRenderOptions, paneScene } from './paneControl';
import { currentScene } from './sceneCache';
import { useView3d } from './view3dStore';

export function WorkPane() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const toolId = useEditor((s) => s.toolId);
  const cursor = tools.get(toolId)?.cursor ?? 'default';

  useEffect(() => {
    const canvas = canvasRef.current!;
    const overlay = overlayRef.current!;
    const wrap = wrapRef.current!;
    let gpuCtx: GPUCanvasContext | null = null;
    let gpuFor: Engine | null = null;
    let pointer: [number, number] | null = null;
    let toolPointer: number | null = null;
    let navPointer: number | null = null;

    const frame = (): { fv: FrameView; scene: EvaluatedScene } => {
      const scene = paneScene('work', currentScene());
      return { scene, fv: paneFrameView('work', scene, canvas.width, canvas.height) };
    };

    const ctx: ToolContext = {
      store: docStore,
      get engine() {
        return getEngine();
      },
      canvas,
      toCanvasPx(e) {
        const r = canvas.getBoundingClientRect();
        return [((e.clientX - r.left) * canvas.width) / Math.max(1, r.width), ((e.clientY - r.top) * canvas.height) / Math.max(1, r.height)];
      },
      frameView: () => frame().fv,
      hitSurface(px, py) {
        const { fv, scene } = frame();
        return hitActiveSurface(fv, scene, px, py);
      },
      pxPerUnit() {
        const { fv } = frame();
        const a = worldToCanvas([0, 0, 0], fv.vp, fv.size);
        const b = worldToCanvas([1, 0, 0], fv.vp, fv.size);
        return a && b ? Math.hypot(b[0] - a[0], b[1] - a[1]) : 1;
      },
      requestRender,
    };

    const render = (engine: Engine) => {
      if (canvas.width < 2 || canvas.height < 2) return;
      if (gpuFor !== engine) {
        gpuCtx = canvas.getContext('webgpu');
        gpuCtx?.configure({ device: engine.device, format: engine.format, alphaMode: 'premultiplied' });
        gpuFor = engine;
      }
      if (!gpuCtx) return;
      try {
        engine.renderFrame(useEditor.getState().frame, {
          ...paneRenderOptions('work', canvas.width, canvas.height),
          target: { view: gpuCtx.getCurrentTexture().createView(), width: canvas.width, height: canvas.height },
          clearColor: [0.13, 0.13, 0.15, 1],
        });
      } catch (err) {
        console.error('[work view] render failed', err);
      }
      drawOverlay(engine);
    };

    const drawOverlay = (engine: Engine) => {
      const g = overlay.getContext('2d');
      if (!g) return;
      g.clearRect(0, 0, overlay.width, overlay.height);
      const { fv, scene } = frame();
      drawPaneOverlay('work', g, fv, scene);
      const s = useEditor.getState();
      g.strokeStyle = 'rgba(40,150,255,0.9)';
      g.lineWidth = Math.max(1, window.devicePixelRatio || 1);
      for (const id of s.selection) {
        const pts = engine.strokeOutline(id);
        if (!pts) continue;
        g.beginPath();
        for (let i = 0; i < pts.length / 3; i++) (i ? g.lineTo : g.moveTo).call(g, pts[i * 3], pts[i * 3 + 1]);
        g.stroke();
      }
      tools.get(s.toolId)?.drawOverlay?.(g, ctx, pointer);
    };
    setPaneRenderer('work', render);

    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      const w = Math.max(1, Math.floor(wrap.clientWidth * dpr));
      const h = Math.max(1, Math.floor(wrap.clientHeight * dpr));
      for (const c of [canvas, overlay]) {
        if (c.width !== w || c.height !== h) {
          c.width = w;
          c.height = h;
        }
      }
      requestRender();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    resize();

    const capture = (id: number) => {
      try {
        canvas.setPointerCapture(id);
      } catch {
        /* synthetic pointer */
      }
    };
    const activate = () => {
      if (useView3d.getState().activePane !== 'work') {
        useView3d.setState({ activePane: 'work' });
        requestRender();
      }
    };
    const onDown = (e: PointerEvent) => {
      canvas.focus();
      activate();
      const [x, y] = ctx.toCanvasPx(e);
      if (navDown('work', e, x, y)) {
        e.preventDefault();
        capture(e.pointerId);
        navPointer = e.pointerId;
        return;
      }
      const tool = tools.get(useEditor.getState().toolId);
      if (!tool?.onPointerDown) return;
      ensureLastFrame('work', getEngine());
      if (tool.id === 'brush' && e.button === 0) maybeCreateFollowPage('work');
      capture(e.pointerId);
      toolPointer = e.pointerId;
      tool.onPointerDown(e, ctx);
    };
    const onMove = (e: PointerEvent) => {
      const [x, y] = ctx.toCanvasPx(e);
      pointer = [x, y];
      activate();
      if (navPointer === e.pointerId && navActive()) {
        navMove(x, y, frame().fv);
        return;
      }
      tools.get(useEditor.getState().toolId)?.onPointerMove?.(e, ctx);
      requestRender();
    };
    const onUp = (e: PointerEvent) => {
      if (navPointer === e.pointerId) {
        navPointer = null;
        navUp();
        return;
      }
      if (toolPointer === e.pointerId) {
        toolPointer = null;
        tools.get(useEditor.getState().toolId)?.onPointerUp?.(e, ctx);
      }
    };
    const onCancel = (e: PointerEvent) => {
      if (toolPointer === e.pointerId) {
        toolPointer = null;
        tools.get(useEditor.getState().toolId)?.onCancel?.(ctx);
      }
      if (navPointer === e.pointerId) {
        navPointer = null;
        navUp();
      }
    };
    const onLeave = () => {
      pointer = null;
      requestRender();
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const [x, y] = ctx.toCanvasPx(e);
      navWheel('work', e, x, y, frame().fv);
    };
    const noMenu = (e: Event) => e.preventDefault();
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onCancel);
    canvas.addEventListener('pointerleave', onLeave);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('contextmenu', noMenu);
    const unsub = useView3d.subscribe((s, p) => {
      if (s.work !== p.work || s.layout !== p.layout || s.maximised !== p.maximised || s.look !== p.look || s.workPaneView !== p.workPaneView) requestRender();
    });
    requestRender();
    return () => {
      setPaneRenderer('work', null);
      ro.disconnect();
      unsub();
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onCancel);
      canvas.removeEventListener('pointerleave', onLeave);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('contextmenu', noMenu);
      gpuCtx?.unconfigure();
    };
  }, []);

  return (
    <div className="pd-viewport pd-workpane" ref={wrapRef}>
      <canvas ref={canvasRef} className="pd-canvas" tabIndex={0} style={{ cursor }} />
      <canvas ref={overlayRef} className="pd-overlay" />
    </div>
  );
}
