/** Discovers src/engine/modifiers/*.mod.ts (none ship yet; see docs/ARCHITECTURE.md). */
import.meta.glob('./*.mod.ts', { eager: true });

export * from './registry';
