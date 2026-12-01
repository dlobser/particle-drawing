/**
 * Runs pen-up fit jobs in a module Web Worker with a synchronous fallback (no Worker, the worker
 * failed, or the preference is off). Results are delivered in submission order, so strokes commit in
 * the order they were drawn. Small strokes run inline (a worker round trip costs more).
 */
import { drawingPrefs } from './drawingState';
import { runFitJob, type FitJob, type FitResult } from './fitJob';

interface Pending {
  job: FitJob;
  done: (r: FitResult) => void;
  /** Runs on the main thread once everything before it is delivered. */
  inline: boolean;
  result?: FitResult;
}

let worker: Worker | null = null;
let broken = false;
let nextId = 1;
const queue: Pending[] = [];

/** Below this many samples the job runs inline. */
export const WORKER_MIN_SAMPLES = 64;

/** Deliver finished jobs from the front of the queue, in order. */
function drain() {
  while (queue.length) {
    const p = queue[0];
    if (p.inline) p.result = runFitJob(p.job);
    if (!p.result) return;
    queue.shift();
    p.done(p.result);
  }
}

function getWorker(): Worker | null {
  if (broken || typeof Worker === 'undefined') return null;
  if (worker) return worker;
  try {
    worker = new Worker(new URL('./fit.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<FitResult & { error?: string }>) => {
      const p = queue.find((q) => q.job.id === e.data.id);
      if (!p) return;
      p.result = e.data.error ? runFitJob(p.job) : e.data;
      drain();
    };
    worker.onerror = (err) => {
      console.warn('[fit worker] failed; fitting on the main thread from now on', err);
      broken = true;
      worker?.terminate();
      worker = null;
      for (const p of queue) p.inline = true;
      drain();
    };
    return worker;
  } catch {
    broken = true;
    return null;
  }
}

/** Fit inline or in the worker; `done` is called exactly once (synchronously when nothing is queued). */
export function submitFit(job: Omit<FitJob, 'id'>, done: (r: FitResult) => void): void {
  const full: FitJob = { ...job, id: nextId++ };
  const w = drawingPrefs().fitInWorker && job.samples.length >= WORKER_MIN_SAMPLES ? getWorker() : null;
  queue.push({ job: full, done, inline: !w });
  if (w) w.postMessage(full);
  else drain();
}

/** Jobs not delivered yet (the brush keeps its live stroke on screen meanwhile). */
export const pendingFits = () => queue.length;
