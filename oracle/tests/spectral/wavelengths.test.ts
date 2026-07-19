// The rotation and f32-exactness obligations of design/04: companions evenly
// spaced with wraparound, every emitted wavelength exactly representable in
// f32, and the whole set inside the committed domain for every valid sample.
import { describe, expect, it } from 'vitest';
import {
  LAMBDA_MAX,
  LAMBDA_MIN,
  WAVELENGTH_COUNT,
  heroWavelength,
  pathWavelengths,
  uniformDistribution,
  wavelengthPdfSum,
} from '../../src/spectral';

// Unit samples as the sampling system actually produces them: k/2^24.
const unit = (k: number) => k / 2 ** 24;
const SAMPLES = [0, 1, 12345, 2 ** 23, 2 ** 24 - 1].map(unit);

describe('spectral/wavelengths', () => {
  it('emits only f32-exact wavelengths inside the closed domain [360, 830]', () => {
    // Closed on the right: u within half an f32 ulp of 1 rounds the hero to
    // exactly 830 (the documented endpoint behavior in wavelengths.ts).
    for (const u of SAMPLES) {
      for (const lambda of pathWavelengths(u)) {
        expect(Math.fround(lambda)).toBe(lambda);
        expect(lambda).toBeGreaterThanOrEqual(LAMBDA_MIN);
        expect(lambda).toBeLessThanOrEqual(LAMBDA_MAX);
      }
    }
  });

  it('lane 0 is the hero', () => {
    for (const u of SAMPLES) {
      expect(pathWavelengths(u)[0]).toBe(heroWavelength(u));
    }
  });

  it('places companions at equal rotations with wraparound (Wilkie eq. 5)', () => {
    const range = LAMBDA_MAX - LAMBDA_MIN;
    const stride = range / WAVELENGTH_COUNT;
    for (const u of SAMPLES) {
      const lanes = pathWavelengths(u);
      for (let j = 1; j < WAVELENGTH_COUNT; j++) {
        const expected = ((lanes[0]! - LAMBDA_MIN + j * stride) % range) + LAMBDA_MIN;
        // f32 arithmetic vs f64 modular arithmetic: agreement to f32 ulp scale.
        expect(Math.abs(lanes[j]! - expected)).toBeLessThan(1e-3);
      }
    }
  });

  it('covers the range evenly: lane gaps are all range/C', () => {
    for (const u of SAMPLES) {
      const sorted = [...pathWavelengths(u)].sort((a, b) => a - b);
      for (let j = 1; j < WAVELENGTH_COUNT; j++) {
        expect(sorted[j]! - sorted[j - 1]!).toBeCloseTo(470 / WAVELENGTH_COUNT, 2);
      }
    }
  });

  it('uniform distribution: pdf integrates to 1 and the MIS sum is C/range', () => {
    expect(uniformDistribution.pdf(500) * (LAMBDA_MAX - LAMBDA_MIN)).toBeCloseTo(1, 12);
    expect(uniformDistribution.pdf(LAMBDA_MIN - 1)).toBe(0);
    expect(uniformDistribution.pdf(LAMBDA_MAX + 1)).toBe(0);
    for (const u of SAMPLES) {
      expect(wavelengthPdfSum(uniformDistribution, u)).toBeCloseTo(WAVELENGTH_COUNT / 470, 12);
    }
  });
});
