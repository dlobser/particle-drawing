/** Public API of the engine. No React. */
export * from './engine';
export * from './camera';
export * from './frameCamera';
export * from './evaluate';
export * from './bake/layout';
export { bakeStroke } from './bake/bakeStroke';
export { LiveStrokeBuilder, type LiveChannels } from './bake/live';
export * from './modifiers';
export * from './styles';
export { pickStrokeAt, projectBaked } from './pick';
// stroke sound: generator, cached events, offline mixdown (registers with core/audio/mix.ts)
export * from './sound';
