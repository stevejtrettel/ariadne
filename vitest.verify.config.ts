// The verification tier: slow, statistical, mathematical referee tests
// (chi-square sample-vs-pdf, normalization, energy conservation,
// reciprocity). Run via `npm run verify`; excluded from the fast suite.
// Owner-adjudicated 2026-07-20; standing obligation from stage 2 onward.
import { defineConfig } from 'vite';

export default defineConfig({
  test: {
    include: ['tests/verify/**/*.verify.test.ts'],
    // Referee batteries are allowed to take their time.
    testTimeout: 600_000,
  },
});
