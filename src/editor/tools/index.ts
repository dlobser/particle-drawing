/** Discovers src/editor/tools/*.tool.ts. */
import.meta.glob('./*.tool.ts', { eager: true });

export * from './registry';
