/**
 * Pen-up processing as a pure job (Schneider curve fit + channel curves from the dynamics grid), run
 * in a Web Worker (fit.worker.ts) when available, else synchronously. Same maths as before
 * (docs/DECISIONS.md 16): the brush only waits for the result before its single AddStroke command.
 */
import { buildChannelCurves, type Brush, type PenSample } from '../../core';
import type { Curve1D } from '../../curves/curve1d';
import { fitBezierPath } from '../../curves/fit';
import type { Vec3 } from '../../curves/vec3';

export interface FitJob {
  id: number;
  samples: PenSample[];
  brush: Brush;
  seed: number;
  tolerance: number;
  cornerAngle: number;
}

export interface FitResult {
  id: number;
  points: number[];
  channels: Record<string, Curve1D>;
}

export function runFitJob(job: FitJob): FitResult {
  const points: Vec3[] = job.samples.map((s) => [s.x, s.y, s.z]);
  const fit = fitBezierPath(points, { tolerance: job.tolerance, cornerAngleDeg: job.cornerAngle });
  return { id: job.id, points: fit.path.points, channels: buildChannelCurves(job.samples, job.brush, job.seed) };
}
