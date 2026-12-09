/**
 * Stroke sound in the engine: the event generator over evaluated strokes, the cached per-frame API
 * and the offline mixdown (importing this module registers the mixdown with core/audio/mix.ts).
 */
export * from './generate';
export * from './cache';
export * from './mixdown';
export { sampleStrokeLocal, projectStroke, inputsAt, type LocalSoundSamples, type ProjectionInfo } from './strokeSamples';
