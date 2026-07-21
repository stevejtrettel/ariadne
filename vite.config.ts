/// <reference types="vitest/config" />
import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    target: 'es2022',
    rollupOptions: {
      input: {
        main: 'index.html',
        probes: 'probes.html',
        reference: 'reference.html',
      },
    },
  },
  test: {
    include: ['tests/**/*.test.ts', 'src/**/*.test.ts', 'first-attempt/tests/**/*.test.ts'],
    // The verification tier (slow statistical referees) runs separately:
    // `npm run verify` → vitest.verify.config.ts.
    exclude: ['tests/verify/**', '**/node_modules/**'],
  },
});
