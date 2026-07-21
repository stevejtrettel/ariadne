// CPU-testable pieces of the probe harness. The GPU-side behavior is verified
// by the probes themselves in the browser; here we pin the statistics and a
// drift tripwire between the WGSL sampling mirror and its TS source of truth.
import { describe, expect, it } from 'vitest';
import { median } from '../../src/probes/harness/timing';
import { firstMismatch } from '../../src/probes/harness/buffers';
import samplingWgsl from '../../src/sampling/sampling.wgsl?raw';

describe('probes/harness', () => {
  it('median handles odd, even, and single-element inputs', () => {
    expect(median([3])).toBe(3);
    expect(median([1, 9, 5])).toBe(5);
    expect(median([1, 2, 3, 10])).toBe(2.5);
    expect(median([10, 1])).toBe(5.5);
  });

  it('firstMismatch finds differences and length mismatches', () => {
    expect(firstMismatch(new Uint32Array([1, 2, 3]), new Uint32Array([1, 2, 3]))).toBe(-1);
    expect(firstMismatch(new Uint32Array([1, 5, 3]), new Uint32Array([1, 2, 3]))).toBe(1);
    expect(firstMismatch(new Uint32Array([1, 2]), new Uint32Array([1, 2, 3]))).toBe(2);
  });
});

describe('sampling.wgsl mirror', () => {
  it('contains the exact constants of the TS implementation', () => {
    // Tripwire: if either side's constants change without the other, P1 will
    // fail on the GPU — but this catches the drift at unit-test speed.
    for (const constant of [
      '1664525u',
      '1013904223u',
      '0x9e3779b9u',
      '0x85ebca6bu',
      '0xc2b2ae35u',
      '0x1p-24',
      'u >> 8u',
    ]) {
      expect(samplingWgsl).toContain(constant);
    }
  });

  it('exposes the functions the probes and future kernels compose', () => {
    for (const fn of [
      'fn pcg4d(',
      'fn unit_from_u32(',
      'fn sample_seed_mix(',
      'fn sample_value(',
    ]) {
      expect(samplingWgsl).toContain(fn);
    }
  });
});
