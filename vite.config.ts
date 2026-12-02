/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { forgeHarness } from './src/forge-node/harness/vitePlugin';

export default defineConfig({
  plugins: [react(), forgeHarness()],
  build: { target: 'es2022', sourcemap: true },
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
});
