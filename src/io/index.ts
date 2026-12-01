/** Discovers src/io/*.io.ts. */
import.meta.glob('./*.io.ts', { eager: true });

export * from './registry';
export * from './autosave';
