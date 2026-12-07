/**
 * Viewport: WebGPU canvas + 2D overlay. Creates the engine, runs the render-on-demand loop, routes
 * pointer events to the active tool, and handles view navigation (never moves the camera):
 * wheel = zoom at cursor, middle-drag or Space+drag = pan, Shift+Space+drag = rotate view.
 */
import { useEffect, useRef } from 'react';
import { connectEngineToStore, createEngine, EngineUnavailableError, type Engine, type FrameView } from '../../engine';
import { rotateViewAt, worldToCanvas, zoomViewAt } from '../../engine/camera';
import { evaluateScene } from '../../engine/evaluate';
import { drawPaneOverlay } from '../viewport3d/overlay';
import { ensureLastFrame, markRendered, renderWorkPane, setPaneRenderer } from '../viewport3d/panes';
import { hitActiveSurface, maybeCreateFollowPage, navActive, navDown, navMove, navUp, navWheel, paneFrameView, paneRenderOptions, paneScene } from '../viewport3d/paneControl';
import { useView3d } from '../viewport3d/view3dStore';
import { useEditor } from '../state/editorStore';
import { consumeRenderRequest, docStore, getEngine, playbackDriver, requestRender, setEngine } from '../state/session';
import { tools, type ToolContext } from '../tools';
import { navKeys } from './navigation';
import { touchNav } from '../drawing/touchNav';
import { drawDrawingOverlays } from '../drawing/overlays';

export function Viewport() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const engineError = useEditor((s) => s.engineError);
  const toolId = useEditor((s) => s.toolId);
  const cursor = tools.get(toolId)?.cursor ?? 'default';

  useEffect(() => {
    const canvas = canvasRef.current!;
    const overlay = overlayRef.current!;
    const wrap = wrapRef.current!;
    let engine: Engine | null = null;
    let disconnect: (() => void) | null = null;
    let disposed = false;
    let raf = 0;
    let pointer: [number, number] | null = null;
    let nav: { kind: 'pan' | 'rotate'; x: number; y: number; angle: number; id: number } | null = null;
    let toolPointer: number | null = null;
    let lastStatus = 0;
    let lastPlayTime = 0;

    // ---- frame view cache (pure maths; tools use it before/without a GPU frame)
    let fvKey = '';
    let fvCache: { fv: FrameView; scene: ReturnType<typeof evaluateScene> } | null = null;
    const getFrame = () => {
      const st = useEditor.getState();
      const v3 = useView3d.getState();
      const look = v3.look.render;
      const key = `${st.revision}|${st.frame}|${canvas.width}x${canvas.height}|${JSON.stringify(st.view)}|${look}|${look === 'work' ? JSON.stringify(v3.work) : ''}`;
      if (!fvCache || key !== fvKey) {
        const scene = paneScene('render', evaluateScene(docStore.doc, st.frame));
        fvCache = { scene, fv: paneFrameView('render', scene, canvas.width, canvas.height) };
        fvKey = key;
      }
      return fvCache;
    };

    const ctx: ToolContext = {
      store: docStore,
      get engine() {
        return engine;
      },
      canvas,
      toCanvasPx(e) {
        const r = canvas.getBoundingClientRect();
        return [((e.clientX - r.left) * canvas.width) / Math.max(1, r.width), ((e.clientY - r.top) * canvas.height) / Math.max(1, r.height)];
      },
      frameView: () => getFrame().fv,
      hitSurface(px, py) {
        // ray -> active surface (plane / sphere / cylinder), see viewport3d/paneControl.ts
        const { fv, scene } = getFrame();
        return hitActiveSurface(fv, scene, px, py);
      },
      pxPerUnit() {
        const { fv } = getFrame();
        const a = worldToCanvas([0, 0, 0], fv.vp, fv.size);
        const b = worldToCanvas([1, 0, 0], fv.vp, fv.size);
        return a && b ? Math.hypot(b[0] - a[0], b[1] - a[1]) : 1;
      },
      requestRender,
    };

    // ---- engine
    createEngine(canvas)
      .then((e) => {
        if (disposed) {
          e.destroy();
          return;
        }
        engine = e;
        engine.onNeedsRedraw = requestRender;
        disconnect = connectEngineToStore(engine, docStore);
        setEngine(engine);
        useEditor.setState({ engineError: null });
      })
      .catch((err) => {
        const msg = err instanceof EngineUnavailableError ? err.message : `Could not start the renderer: ${(err as Error).message}`;
        useEditor.setState({ engineError: msg });
        console.error(err);
      });

    // ---- sizing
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

    // ---- frame loop (render on demand, or continuously while playing)
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const st = useEditor.getState();
      if (st.playing && !playbackDriver.external) {
        const fps = docStore.doc.settings.fps;
        if (!lastPlayTime) lastPlayTime = now;
        const adv = Math.floor(((now - lastPlayTime) / 1000) * fps);
        if (adv > 0) {
          lastPlayTime += (adv * 1000) / fps;
          st.setFrame((st.frame + adv) % Math.max(1, docStore.doc.settings.frames));
          requestRender();
        }
      } else lastPlayTime = 0;
      if (!consumeRenderRequest()) return;
      const s = useEditor.getState();
      if (engine) renderWorkPane(engine, 'before');
      if (engine) {
        try {
          const stats = engine.renderFrame(s.frame, paneRenderOptions('render', canvas.width, canvas.height));
          markRendered('render');
          if (now - lastStatus > 250) {
            lastStatus = now;
            s.setStatus({ dots: stats.dots, segments: stats.segments, strokes: stats.strokes, frameMs: stats.cpuMs, bakes: stats.bakes });
          }
        } catch (err) {
          console.error('[viewport] render failed', err);
        }
      }
      drawOverlay();
      if (engine) renderWorkPane(engine, 'after');
    };
    raf = requestAnimationFrame(loop);
    // re-render this pane on demand (the work pane may have rendered last; picking uses the last frame)
    setPaneRenderer('render', (e) => {
      e.renderFrame(useEditor.getState().frame, paneRenderOptions('render', canvas.width, canvas.height));
      drawOverlay();
    });

    const drawOverlay = () => {
      const g = overlay.getContext('2d');
      if (!g) return;
      g.clearRect(0, 0, overlay.width, overlay.height);
      const s = useEditor.getState();
      const e = getEngine();
      const frame = getFrame();
      drawPaneOverlay('render', g, frame.fv, frame.scene);
      drawDrawingOverlays(g, frame.fv); // reference + guides, never rendered (drawing/overlays.ts)
      if (e) {
        g.strokeStyle = 'rgba(40,150,255,0.9)';
        g.lineWidth = Math.max(1, window.devicePixelRatio || 1);
        for (const id of s.selection) {
          const pts = e.strokeOutline(id);
          if (!pts) continue;
          g.beginPath();
          for (let i = 0; i < pts.length / 3; i++) {
            if (i === 0) g.moveTo(pts[0], pts[1]);
            else g.lineTo(pts[i * 3], pts[i * 3 + 1]);
          }
          g.stroke();
        }
      }
      tools.get(s.toolId)?.drawOverlay?.(g, ctx, pointer);
    };

    // ---- input
    const capture = (id: number) => {
      try {
        canvas.setPointerCapture(id);
      } catch {
        /* synthetic or already-released pointer */
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      canvas.focus();
      const [x, y] = ctx.toCanvasPx(e);
      useView3d.setState({ activePane: 'render' });
      // touch: palm rejection + two-finger pan/zoom/rotate (drawing/touchNav.ts)
      if (touchNav.down(e, [x, y])) {
        e.preventDefault();
        capture(e.pointerId);
        return;
      }
      // Alt navigation: moves the 2D view while the render camera is locked, the camera when unlocked
      if (navDown('render', e, x, y)) {
        e.preventDefault();
        capture(e.pointerId);
        return;
      }
      const wantsNav = e.button === 1 || navKeys.space || e.pointerType === 'touch';
      if (wantsNav && navKeys.space) navKeys.used = true;
      if (wantsNav) {
        e.preventDefault();
        capture(e.pointerId);
        const rotate = navKeys.space && e.shiftKey;
        nav = { kind: rotate ? 'rotate' : 'pan', x, y, angle: Math.atan2(y - canvas.height / 2, x - canvas.width / 2), id: e.pointerId };
        return;
      }
      const tool = tools.get(useEditor.getState().toolId);
      if (!tool?.onPointerDown) return;
      ensureLastFrame('render', engine);
      if (tool.id === 'brush' && e.button === 0) maybeCreateFollowPage('render');
      capture(e.pointerId);
      toolPointer = e.pointerId;
      tool.onPointerDown(e, ctx);
    };
    const onPointerMove = (e: PointerEvent) => {
      const [x, y] = ctx.toCanvasPx(e);
      pointer = [x, y];
      if (touchNav.move(e, [x, y], getFrame().fv.size)) return;
      if (navActive()) {
        navMove(x, y, getFrame().fv);
        return;
      }
      if (nav && e.pointerId === nav.id) {
        if (nav.kind === 'pan') {
          const dx = x - nav.x, dy = y - nav.y;
          useEditor.getState().setView((v) => ({ ...v, panX: v.panX + dx, panY: v.panY + dy }));
        } else {
          const a = Math.atan2(y - canvas.height / 2, x - canvas.width / 2);
          const size = getFrame().fv.size;
          useEditor.getState().setView((v) => rotateViewAt(v, -(a - nav!.angle), canvas.width / 2, canvas.height / 2, size));
          nav.angle = a;
        }
        nav.x = x;
        nav.y = y;
        requestRender();
        return;
      }
      tools.get(useEditor.getState().toolId)?.onPointerMove?.(e, ctx);
      requestRender();
    };
    const onPointerUp = (e: PointerEvent) => {
      if (touchNav.up(e)) return;
      if (navUp()) return;
      if (nav && e.pointerId === nav.id) {
        nav = null;
        return;
      }
      if (toolPointer === e.pointerId) {
        toolPointer = null;
        tools.get(useEditor.getState().toolId)?.onPointerUp?.(e, ctx);
      }
    };
    const onPointerCancel = (e: PointerEvent) => {
      touchNav.up(e);
      if (toolPointer === e.pointerId) {
        toolPointer = null;
        tools.get(useEditor.getState().toolId)?.onCancel?.(ctx);
      }
      nav = null;
      navUp();
    };
    const onLeave = () => {
      pointer = null;
      requestRender();
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const [x, y] = ctx.toCanvasPx(e);
      if (navWheel('render', e, x, y, getFrame().fv)) return;
      const size = getFrame().fv.size;
      const factor = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0015));
      useEditor.getState().setView((v) => zoomViewAt(v, factor, x, y, size));
      requestRender();
    };
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerCancel);
    canvas.addEventListener('pointerleave', onLeave);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    const unsubTool = useEditor.subscribe((s, prev) => {
      if (s.toolId !== prev.toolId) {
        tools.get(prev.toolId)?.onDeactivate?.(ctx);
        tools.get(s.toolId)?.onActivate?.(ctx);
      }
      if (s.selection !== prev.selection || s.view !== prev.view || s.frame !== prev.frame) requestRender();
    });
    const unsubLook = useView3d.subscribe((s, p) => {
      if (s.look !== p.look || (s.look.render === 'work' && s.work !== p.work)) requestRender();
    });

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      setPaneRenderer('render', null);
      ro.disconnect();
      unsubTool();
      unsubLook();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerCancel);
      canvas.removeEventListener('pointerleave', onLeave);
      canvas.removeEventListener('wheel', onWheel);
      disconnect?.();
      if (engine) {
        setEngine(null);
        engine.destroy();
      }
    };
  }, []);

  return (
    <div className="pd-viewport" ref={wrapRef}>
      <canvas ref={canvasRef} className="pd-canvas" tabIndex={0} style={{ cursor }} />
      <canvas ref={overlayRef} className="pd-overlay" />
      {engineError ? (
        <div className="pd-viewport-message" role="alert">
          <h2>Renderer unavailable</h2>
          <p>{engineError}</p>
          <p className="pd-muted">The document, panels, save and load still work.</p>
        </div>
      ) : null}
    </div>
  );
}
