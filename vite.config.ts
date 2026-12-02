/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { forgeHarness } from './src/forge-node/harness/vitePlugin';

export default defineConfig({
  // PD_BASE: the sub-path the app is served from (GitHub Pages serves it at /particle-drawing/).
  base: process.env.PD_BASE || '/',
  plugins: [react(), forgeHarness()],
  build: { target: 'es2022', sourcemap: true },
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
});
