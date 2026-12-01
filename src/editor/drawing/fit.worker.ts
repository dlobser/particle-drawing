/// <reference lib="webworker" />
/** Worker side of the pen-up fit (see fitJob.ts / fitClient.ts). */
import { runFitJob, type FitJob } from './fitJob';

self.onmessage = (e: MessageEvent<FitJob>) => {
  try {
    (self as unknown as Worker).postMessage(runFitJob(e.data));
  } catch (err) {
    (self as unknown as Worker).postMessage({ id: e.data.id, error: String(err) });
  }
};
