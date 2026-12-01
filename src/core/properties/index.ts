/**
 * Property discovery. Every src/core/properties/*.props.ts file registers its properties when
 * imported; this module imports them all. Import property APIs from here, not from ./registry.
 */
import.meta.glob('./*.props.ts', { eager: true });

export * from './registry';
export * from './resolve';
