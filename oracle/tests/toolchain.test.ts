// Proves the test harness resolves WGSL ?raw imports the same way Vite does.
import { describe, expect, it } from 'vitest';
import smokeTestShader from '../src/shaders/smoke-test.wgsl?raw';

describe('toolchain', () => {
  it('imports WGSL sources as strings', () => {
    expect(typeof smokeTestShader).toBe('string');
    expect(smokeTestShader).toContain('@fragment');
  });
});
