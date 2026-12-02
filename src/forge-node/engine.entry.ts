/**
 * Entry of the headless engine bundle (`npm run build:forge` -> dist/forge/particle-drawing-engine.js):
 * one self-contained ES module, no bare imports, no React. Imported at run time by
 * particle_drawing.node.js (Forge) and by the local harness.
 */
export { createHeadlessEngine, loadProjectDocument } from './headless';
export type {
  AnyCanvas, ExposedInfo, FrameTime, HeadlessEngine, PassName, ProjectInfo, ProjectSource, RenderRequest, RenderResult,
} from './headless';
export { idCode, packDepth, packId, strokeIdForCode, unpackDepth, unpackId, depthStep } from '../engine/passes/depthPack';
export { LINK_CHANNEL, LinkReceiver, PatchBuilder, applyPatch } from './protocol';
export type { LinkMessage, PatchMessage, SnapshotMessage, HelloMessage } from './protocol';

/** Bumped when the bundle's API changes incompatibly (the node checks it). */
export const ENGINE_API_VERSION = 1;
