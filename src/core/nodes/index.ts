/** Discovers every src/core/nodes/*.node.ts. Import node APIs from here. */
import.meta.glob('./*.node.ts', { eager: true });

export * from './registry';
