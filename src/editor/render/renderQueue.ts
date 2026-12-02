/**
 * Render queue (spec "export": several jobs, progress, time remaining, pause, cancel, re-render failed
 * frames). Jobs run one after another through io/render/runner.ts. Settings for new jobs persist in
 * localStorage (editor preference, not document data).
 */
import { create } from 'zustand';
import { detectSinks, createSink, downloadBlob, hasFolderApi, pickedFolderName, pickOutputFolder, type SinkChoice, type SinkKind } from '../../io/render/sinks';
import { runRender, type JobControl } from '../../io/render/runner';
import { defaultRenderSettings, frameList, playblastSettings, type RenderSettings } from '../../io/render/settings';
import { projectBaseName } from '../../io/projectFiles';
import { safeFilePart } from '../../io/naming';
import { useEditor } from '../state/editorStore';
import { docStore, getEngine, requestRender } from '../state/session';

export type JobStatus = 'queued' | 'running' | 'paused' | 'done' | 'failed' | 'cancelled';

export interface RenderJob {
  id: number;
  label: string;
  settings: RenderSettings;
  frames: number[];
  status: JobStatus;
  sinkKind: SinkKind;
  doneFrames: number[];
  failed: Record<number, string>;
  current?: number;
  startedAt?: number;
  msPerFrame: number;
  note: string;
  warnings: string[];
  control: JobControl;
}

interface RenderQueueState {
  settings: RenderSettings;
  sinks: SinkChoice | null;
  /** User override of the automatic choice. */
  sinkOverride: SinkKind | null;
  jobs: RenderJob[];
  running: boolean;
  setSettings(patch: Partial<RenderSettings>): void;
  resetSettings(): void;
  refreshSinks(): Promise<SinkChoice>;
}

const KEY = 'pd.render.settings.v1';
function loadSettings(): RenderSettings {
  const base = defaultRenderSettings();
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<RenderSettings> | null;
    return s ? { ...base, ...s, playblast: false } : base;
  } catch {
    return base;
  }
}

export const useRenderQueue = create<RenderQueueState>((set, get) => ({
  settings: loadSettings(),
  sinks: null,
  sinkOverride: null,
  jobs: [],
  running: false,
  setSettings(patch) {
    const settings = { ...get().settings, ...patch };
    set({ settings });
    try {
      localStorage.setItem(KEY, JSON.stringify(settings));
    } catch {
      /* ignore */
    }
  },
  resetSettings() {
    get().setSettings(defaultRenderSettings(docStore.doc));
  },
  async refreshSinks() {
    const sinks = await detectSinks();
    set({ sinks });
    return sinks;
  },
}));

let nextId = 1;

function update(id: number, patch: Partial<RenderJob> | ((j: RenderJob) => Partial<RenderJob>)) {
  useRenderQueue.setState((s) => ({ jobs: s.jobs.map((j) => (j.id === id ? { ...j, ...(typeof patch === 'function' ? patch(j) : patch) } : j)) }));
}

/** The sink kind a new job will use. */
export function effectiveSink(): SinkKind {
  const s = useRenderQueue.getState();
  const auto = s.sinks?.kind ?? 'zip';
  const o = s.sinkOverride;
  if (o === 'helper' && !s.sinks?.helper) return auto;
  if (o === 'folder' && !s.sinks?.folderApi) return auto;
  return o ?? auto;
}

/**
 * Add a job. Call from a click: folder output asks for the folder right away (browsers only allow
 * the picker inside a user gesture).
 */
export async function enqueue(settings: RenderSettings, opts: { frames?: number[]; label?: string } = {}): Promise<RenderJob> {
  const st = useRenderQueue.getState();
  // Probe for the helper only briefly: the folder picker needs the click's user activation, which a
  // long await would use up. Without an answer in time, folder (or ZIP) output is used.
  if (!st.sinks) await Promise.race([st.refreshSinks(), new Promise((r) => setTimeout(r, 250))]);
  const doc = docStore.doc;
  const frames = opts.frames ?? frameList(settings, doc, useEditor.getState().frame);
  const name = settings.name || safeFilePart(projectBaseName(doc));
  let sinkKind: SinkKind = settings.playblast && settings.output === 'video' ? 'zip' : useRenderQueue.getState().sinks ? effectiveSink() : hasFolderApi() ? 'folder' : 'zip';
  let fallbackNote = '';
  if (sinkKind === 'folder' && !pickedFolderName() && !(await pickOutputFolder())) {
    // no folder (cancelled, or the browser refused the picker): download the frames as a ZIP instead
    sinkKind = 'zip';
    fallbackNote = 'No output folder chosen: the frames download as a ZIP';
  }
  const job: RenderJob = {
    id: nextId++,
    label: opts.label ?? `${name}: ${frames.length} frame${frames.length === 1 ? '' : 's'}${settings.output !== 'frames' ? ' + video' : ''}`,
    settings: { ...settings, name },
    frames,
    status: 'queued',
    sinkKind,
    doneFrames: [],
    failed: {},
    msPerFrame: 0,
    note: fallbackNote,
    warnings: [],
    control: { paused: false, cancelled: false },
  };
  useRenderQueue.setState((s) => ({ jobs: [...s.jobs, job] }));
  void pump();
  return job;
}

async function pump() {
  const st = useRenderQueue.getState();
  if (st.running) return;
  const job = st.jobs.find((j) => j.status === 'queued');
  if (!job) return;
  const engine = getEngine();
  if (!engine) {
    update(job.id, { status: 'failed', note: 'No WebGPU engine (the viewport could not start WebGPU)' });
    return;
  }
  useRenderQueue.setState({ running: true });
  update(job.id, { status: 'running', startedAt: performance.now() });
  try {
    const sinks = useRenderQueue.getState().sinks ?? (await useRenderQueue.getState().refreshSinks());
    const videoOnlyDownload = job.settings.output === 'video' && job.sinkKind === 'zip';
    const sink = await createSink(job.sinkKind, job.settings.name, sinks.helper);
    update(job.id, { note: sink.label });
    const res = await runRender({
      engine,
      doc: docStore.doc,
      frames: job.frames,
      settings: job.settings,
      sink,
      helper: sinks.helper,
      control: job.control,
      onProgress: (p) => update(job.id, { current: p.frame, msPerFrame: p.msPerFrame, status: job.control.paused ? 'paused' : 'running' }),
      onFrame: (frame, error) =>
        update(job.id, (j) => (error ? { failed: { ...j.failed, [frame]: error } } : { doneFrames: [...j.doneFrames, frame] })),
      deliverVideo: videoOnlyDownload
        ? async (blob, name) => {
            downloadBlob(blob, name);
            return `${name} (downloaded)`;
          }
        : undefined,
    });
    const failedCount = res.failed.size;
    update(job.id, {
      status: job.control.cancelled ? 'cancelled' : failedCount ? 'failed' : 'done',
      note: job.control.cancelled ? 'Cancelled' : `${res.done.length} frame(s)${failedCount ? `, ${failedCount} failed` : ''} → ${videoOnlyDownload ? res.video ?? '' : res.where}${res.video && !videoOnlyDownload ? `; video ${res.video}` : ''}`,
      warnings: res.warnings,
      current: undefined,
    });
    useEditor.setState({ message: `Render ${job.control.cancelled ? 'cancelled' : 'finished'}: ${job.label}` });
  } catch (e) {
    update(job.id, { status: job.control.cancelled ? 'cancelled' : 'failed', note: (e as Error)?.message ?? String(e), current: undefined });
  } finally {
    useRenderQueue.setState({ running: false });
    requestRender();
    void pump();
  }
}

export function pauseJob(id: number, paused: boolean) {
  const j = useRenderQueue.getState().jobs.find((x) => x.id === id);
  if (!j) return;
  j.control.paused = paused;
  update(id, { status: paused ? 'paused' : j.status === 'queued' ? 'queued' : 'running' });
}

export function cancelJob(id: number) {
  const j = useRenderQueue.getState().jobs.find((x) => x.id === id);
  if (!j) return;
  j.control.cancelled = true;
  j.control.paused = false;
  if (j.status === 'queued') update(id, { status: 'cancelled' });
}

export function removeFinished() {
  useRenderQueue.setState((s) => ({ jobs: s.jobs.filter((j) => j.status === 'queued' || j.status === 'running' || j.status === 'paused') }));
}

/** Re-render only the frames that failed (frames only, no video). */
export async function retryFailed(id: number) {
  const j = useRenderQueue.getState().jobs.find((x) => x.id === id);
  if (!j) return;
  const frames = Object.keys(j.failed).map(Number);
  if (!frames.length) return;
  await enqueue({ ...j.settings, output: 'frames' }, { frames, label: `${j.settings.name}: re-render ${frames.length} failed frame(s)` });
}

export async function playblast() {
  const doc = docStore.doc;
  const s = playblastSettings(doc, useEditor.getState().frame);
  s.name = `${safeFilePart(projectBaseName(doc))}_playblast`;
  return enqueue(s, { label: `Playblast ${s.name}` });
}

/** ETA in ms for a running job. */
export function remainingMs(j: RenderJob): number {
  const left = j.frames.length - j.doneFrames.length - Object.keys(j.failed).length;
  return j.msPerFrame * Math.max(0, left);
}
